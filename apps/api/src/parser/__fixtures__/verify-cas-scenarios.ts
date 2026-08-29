import 'dotenv/config';
import '../../config/pg-date';
import { readFileSync } from 'node:fs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppDataSource } from '../../database/data-source';
import { Scheme } from '../../database/entities';
import { PortfolioWriter } from '../../ingestion/portfolio-writer.service';
import { CasParserService } from '../cas-parser.service';
import { PdfTextExtractor } from '../pdf-text.extractor';
import { SchemeNormaliser } from '../scheme-normaliser';
import { signedAmount, signedUnits } from '../types';
import { generateAll, PASSWORD, SCENARIOS } from './generate-cas-scenarios';

/**
 * Drive every generated CAS scenario through the real parse pipeline
 * (decrypt → detect registrar → extract → normalise → reconcile) and print what
 * came out. Needs Postgres up and `npm run seed:schemes` applied, since the
 * normaliser resolves ISINs against the schemes table.
 *
 *   npx tsx apps/api/src/parser/__fixtures__/verify-cas-scenarios.ts
 */
async function main() {
  const ds = await AppDataSource.initialize();
  const parser = new CasParserService(
    new PdfTextExtractor(),
    new SchemeNormaliser(ds.getRepository(Scheme)),
  );

  const dir = mkdtempSync(join(tmpdir(), 'cas-'));
  await generateAll(dir);

  let failures = 0;

  for (const scenario of SCENARIOS) {
    console.log(`\n${'='.repeat(72)}\n${scenario.name}\n  ${scenario.intent}`);
    const pdf = readFileSync(join(dir, `${scenario.name}.pdf`));

    try {
      const { statement, warnings } = await parser.parse(pdf, PASSWORD);
      console.log(
        `  registrar=${statement.registrar}  period=${statement.statementFrom}..${statement.statementTo}  folios=${statement.folios.length}`,
      );

      for (const folio of statement.folios) {
        console.log(`  folio ${folio.folioNo} (${folio.amc})`);
        for (const s of folio.schemes) {
          const ledger = s.transactions.reduce((n, t) => n + signedUnits(t), 0);
          const cash = s.transactions.reduce((n, t) => n + signedAmount(t), 0);
          console.log(
            `    ${s.rawName}\n` +
              `      isin=${s.isin} code=${s.schemeCode ?? 'UNRESOLVED'}\n` +
              `      open=${s.openingUnits} + ledger=${ledger.toFixed(4)} = ${(s.openingUnits + ledger).toFixed(4)}  (stated close ${s.closingUnits})\n` +
              `      txns=${s.transactions.length} [${s.transactions.map((t) => t.type).join(', ')}]  netCash=${cash.toFixed(2)}`,
          );
        }
      }
      console.log(
        `  warnings: ${warnings.length ? warnings.map((w) => w.code).join(', ') : 'none'}`,
      );
      for (const w of warnings) console.log(`    - ${w.detail}`);

      const outcome = check(scenario.name, statement, warnings);
      console.log(`  ${outcome.ok ? 'PASS' : 'FAIL'}: ${outcome.detail}`);
      if (!outcome.ok) failures++;
    } catch (err) {
      console.log(`  FAIL: threw ${(err as Error).message}`);
      failures++;
    }
  }

  // The external_ref fix is about persistence, not parsing, so it needs a real
  // write: two schemes in one folio with identical same-day rows must survive
  // ON CONFLICT DO NOTHING as two transactions, not one.
  console.log(`\n${'='.repeat(72)}\nexternal_ref collision (write path)`);
  failures += await checkWritePath(ds, dir);

  console.log(`\n${'='.repeat(72)}\ndemo portfolio vs a real statement`);
  failures += await checkDemoIsolation(ds, dir);

  // Wrong password must be a typed parse error, not a crash.
  console.log(`\n${'='.repeat(72)}\nwrong-password`);
  try {
    await parser.parse(readFileSync(join(dir, `${SCENARIOS[0].name}.pdf`)), 'WRONG');
    console.log('  FAIL: parsed with the wrong password');
    failures++;
  } catch (err) {
    const code = (err as { code?: string }).code ?? '(untyped)';
    const ok = code === 'ERR_PASSWORD';
    console.log(`  ${ok ? 'PASS' : 'FAIL'}: threw ${code}`);
    if (!ok) failures++;
  }

  await ds.destroy();
  console.log(`\n${failures === 0 ? 'ALL SCENARIOS PASSED' : `${failures} SCENARIO(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

/**
 * Parse the two-scheme folio and persist it twice: the first write must store
 * both transactions, and the second must add nothing (re-upload is idempotent).
 * Runs in a rolled-back transaction so the dev database is left untouched.
 */
async function checkWritePath(
  ds: typeof AppDataSource,
  dir: string,
): Promise<number> {
  const parser = new CasParserService(
    new PdfTextExtractor(),
    new SchemeNormaliser(ds.getRepository(Scheme)),
  );
  const { statement } = await parser.parse(
    readFileSync(join(dir, 'one-folio-two-schemes.pdf')),
    PASSWORD,
  );

  const runner = ds.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const [{ id: userId }] = await runner.query(
      `INSERT INTO users (kind) VALUES ('demo') RETURNING id`,
    );
    const [{ id: docId }] = await runner.query(
      `INSERT INTO documents (user_id, s3_key, file_hash, status)
       VALUES ($1, 'scenario', $2, 'PARSED') RETURNING id`,
      [userId, `scenario-${Date.now()}`],
    );

    const writer = new PortfolioWriter({
      transaction: (fn: (m: unknown) => Promise<void>) => fn(runner.manager),
    } as never);

    await writer.write(userId, docId, statement);
    const [first] = await runner.query(
      `SELECT COUNT(*)::int AS n FROM transactions WHERE user_id = $1`,
      [userId],
    );
    await writer.write(userId, docId, statement); // idempotent re-upload
    const [second] = await runner.query(
      `SELECT COUNT(*)::int AS n, COUNT(DISTINCT scheme_code)::int AS schemes
         FROM transactions WHERE user_id = $1`,
      [userId],
    );

    const ok = first.n === 2 && second.n === 2 && second.schemes === 2;
    console.log(
      `  first write: ${first.n} txns; after re-upload: ${second.n} txns across ${second.schemes} schemes`,
    );
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'}: ${
        ok
          ? 'both schemes persisted and re-upload stayed idempotent'
          : 'expected 2 transactions across 2 schemes'
      }`,
    );
    return ok ? 0 : 1;
  } finally {
    await runner.rollbackTransaction(); // leave the dev database as we found it
    await runner.release();
  }
}

/**
 * Demo and real portfolios must never coexist for one user: the tools read a
 * single MAX(as_of), so a leftover demo holding blends synthetic positions into
 * a real answer. Seeding the demo also used to delete every folio, holding and
 * transaction the user owned — destroying an uploaded portfolio outright.
 *
 * Runs in a rolled-back transaction, so the dev database is untouched.
 */
async function checkDemoIsolation(
  ds: typeof AppDataSource,
  dir: string,
): Promise<number> {
  const parser = new CasParserService(
    new PdfTextExtractor(),
    new SchemeNormaliser(ds.getRepository(Scheme)),
  );
  const { statement } = await parser.parse(
    readFileSync(join(dir, 'one-folio-two-schemes.pdf')),
    PASSWORD,
  );

  const runner = ds.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const [{ id: userId }] = await runner.query(
      `INSERT INTO users (kind) VALUES ('demo') RETURNING id`,
    );

    // Stand in for a seeded demo portfolio: one document under the sentinel key.
    const [{ id: demoDoc }] = await runner.query(
      `INSERT INTO documents (user_id, s3_key, file_hash, status)
       VALUES ($1, 'demo', $2, 'PARSED') RETURNING id`,
      [userId, `demo-${userId}`],
    );
    const [{ id: demoFolio }] = await runner.query(
      `INSERT INTO folios (user_id, document_id, folio_no, amc)
       VALUES ($1, $2, 'DEMO1001', 'Demo AMC') RETURNING id`,
      [userId, demoDoc],
    );
    await runner.query(
      `INSERT INTO holdings (user_id, folio_id, scheme_code, units, nav, as_of)
       VALUES ($1, $2, '118955', 100, 50, '2024-03-31')`,
      [userId, demoFolio],
    );

    const [{ id: realDoc }] = await runner.query(
      `INSERT INTO documents (user_id, s3_key, file_hash, status)
       VALUES ($1, $2, $3, 'PARSED') RETURNING id`,
      [userId, `raw/${userId}/real.pdf`, `real-${Date.now()}`],
    );

    const writer = new PortfolioWriter({
      transaction: (fn: (m: unknown) => Promise<void>) => fn(runner.manager),
    } as never);
    await writer.write(userId, realDoc, statement);

    const [after] = await runner.query(
      `SELECT
         (SELECT COUNT(*)::int FROM documents WHERE user_id=$1 AND s3_key='demo') AS demo_docs,
         (SELECT COUNT(*)::int FROM folios WHERE user_id=$1 AND folio_no='DEMO1001') AS demo_folios,
         (SELECT COUNT(*)::int FROM holdings WHERE user_id=$1) AS holdings`,
      [userId],
    );

    const ok = after.demo_docs === 0 && after.demo_folios === 0 && after.holdings === 2;
    console.log(
      `  after real upload: demoDocs=${after.demo_docs} demoFolios=${after.demo_folios} holdings=${after.holdings} (expect 0/0/2)`,
    );
    console.log(
      `  ${ok ? 'PASS' : 'FAIL'}: ${
        ok
          ? 'the real statement evicted the demo portfolio and left only its own holdings'
          : 'demo rows survived a real upload — answers would blend the two'
      }`,
    );
    return ok ? 0 : 1;
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

type Statement = Awaited<ReturnType<CasParserService['parse']>>['statement'];
type Warnings = Awaited<ReturnType<CasParserService['parse']>>['warnings'];

function check(
  name: string,
  st: Statement,
  warnings: Warnings,
): { ok: boolean; detail: string } {
  const schemes = st.folios.flatMap((f) => f.schemes);
  const recon = warnings.filter((w) => w.code === 'ERR_RECONCILE');

  switch (name) {
    case 'cams-period-opening':
      return schemes[0]?.openingUnits === 1000 && recon.length === 0
        ? { ok: true, detail: 'opening balance read; reconciles with no warning' }
        : {
            ok: false,
            detail: `opening=${schemes[0]?.openingUnits} recon warnings=${recon.length}`,
          };

    case 'kfintech-names-cams':
      return st.registrar === 'KFINTECH'
        ? { ok: true, detail: 'detected KFINTECH despite the CAMS mention' }
        : { ok: false, detail: `detected ${st.registrar}` };

    case 'one-folio-two-schemes': {
      const folio = st.folios[0];
      const codes = new Set(folio?.schemes.map((s) => s.schemeCode));
      return folio?.schemes.length === 2 && codes.size === 2
        ? { ok: true, detail: 'both schemes parsed under one folio, distinct codes' }
        : {
            ok: false,
            detail: `schemes=${folio?.schemes.length} distinctCodes=${codes.size}`,
          };
    }

    case 'reconcile-mismatch':
      return recon.length === 1
        ? { ok: true, detail: 'mismatch reported' }
        : { ok: false, detail: `expected 1 ERR_RECONCILE, got ${recon.length}` };

    case 'mixed-txn-types': {
      const types = schemes[0]?.transactions.map((t) => t.type) ?? [];
      const want = [
        'PURCHASE',
        'SWITCH_IN',
        'SWITCH_OUT',
        'DIVIDEND_REINVEST',
        'DIVIDEND_PAYOUT',
        'STAMP_DUTY',
        'STT_TAX',
      ];
      const missing = want.filter((t) => !types.includes(t as never));
      return missing.length === 0
        ? { ok: true, detail: `all ${want.length} transaction types classified` }
        : { ok: false, detail: `missing: ${missing.join(', ')}` };
    }

    case 'cams-real-layout': {
      // Each of these defeated the extractor on its own: the folio number ran
      // into the PAN column, the scheme name kept the ARN and the RTA, the ISIN
      // on its own line left the name empty, and the NAV was stranded on the
      // line after the closing balance.
      const folio = st.folios[0];
      const s = schemes[0];
      const problems: string[] = [];
      if (folio?.folioNo !== '12345678/90') {
        problems.push(`folioNo=${folio?.folioNo}`);
      }
      if (s?.rawName !== 'HDFC Flexi Cap Fund - Growth Plan') {
        problems.push(`rawName=${s?.rawName}`);
      }
      if (s?.schemeCode !== '118955') problems.push(`code=${s?.schemeCode}`);
      if (s?.closingNav !== 80.1234) problems.push(`nav=${s?.closingNav}`);
      if (st.asOf !== '2024-03-31') problems.push(`asOf=${st.asOf}`);
      return problems.length === 0
        ? { ok: true, detail: 'folio, name, ISIN, NAV and as_of all read correctly' }
        : { ok: false, detail: problems.join('; ') };
    }

    default:
      return { ok: true, detail: 'no assertion' };
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
