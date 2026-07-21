import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { AppDataSource } from '../apps/api/src/database/data-source';
import {
  EVAL_AS_OF,
  EVAL_HOLDINGS,
  EVAL_TXNS,
  EVAL_USER_ID,
} from './portfolio';

const EVAL_DOC_ID = '00000000-0000-4000-8000-0000000000d0';

function externalRef(
  userId: string,
  folioNo: string,
  date: string,
  type: string,
  amount: number,
  units: number,
): string {
  return createHash('sha1')
    .update([userId, folioNo, date, type, amount, units].join('|'))
    .digest('hex');
}

/** Seed the frozen eval portfolio. Idempotent. Run: `npm run seed:eval`. */
async function run() {
  await AppDataSource.initialize();
  const db = AppDataSource;

  await db.query(
    `INSERT INTO users (id, kind) VALUES ($1, 'demo')
       ON CONFLICT (id) DO NOTHING`,
    [EVAL_USER_ID],
  );
  await db.query(
    `INSERT INTO documents (id, user_id, s3_key, file_hash, status, registrar, statement_to)
       VALUES ($1, $2, 'eval', 'eval', 'PARSED', 'CAMS', $3)
       ON CONFLICT (id) DO NOTHING`,
    [EVAL_DOC_ID, EVAL_USER_ID, EVAL_AS_OF],
  );

  // Clean slate for the eval user (order respects FKs).
  await db.query('DELETE FROM transactions WHERE user_id = $1', [EVAL_USER_ID]);
  await db.query('DELETE FROM holdings WHERE user_id = $1', [EVAL_USER_ID]);
  await db.query('DELETE FROM folios WHERE user_id = $1', [EVAL_USER_ID]);

  const folioIds = new Map<string, string>();
  for (const h of EVAL_HOLDINGS) {
    if (!folioIds.has(h.folioNo)) {
      const id = randomUUID();
      await db.query(
        `INSERT INTO folios (id, user_id, document_id, folio_no, amc)
           VALUES ($1, $2, $3, $4, $5)`,
        [id, EVAL_USER_ID, EVAL_DOC_ID, h.folioNo, h.amc],
      );
      folioIds.set(h.folioNo, id);
    }
    await db.query(
      `INSERT INTO holdings (user_id, folio_id, scheme_code, units, nav, as_of)
         VALUES ($1, $2, $3, $4, $5, $6)`,
      [EVAL_USER_ID, folioIds.get(h.folioNo), h.schemeCode, h.units.toFixed(4), h.nav.toFixed(4), EVAL_AS_OF],
    );
  }

  for (const t of EVAL_TXNS) {
    await db.query(
      `INSERT INTO transactions (user_id, folio_id, scheme_code, txn_date, txn_type, amount, units, nav, external_ref)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        EVAL_USER_ID,
        folioIds.get(t.folioNo),
        t.schemeCode,
        t.date,
        t.type,
        t.amount.toFixed(2),
        t.units.toFixed(4),
        t.nav.toFixed(4),
        externalRef(EVAL_USER_ID, t.folioNo, t.date, t.type, t.amount, t.units),
      ],
    );
  }

  // eslint-disable-next-line no-console
  console.log(
    `Seeded eval portfolio: ${folioIds.size} folios, ${EVAL_HOLDINGS.length} holdings, ${EVAL_TXNS.length} transactions.`,
  );
  await db.destroy();
}

run().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
