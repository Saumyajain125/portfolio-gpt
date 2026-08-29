import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

/**
 * Report which parts of a real CAS the extractor can and cannot read.
 *
 * The extractor's regexes were written against the synthetic pdfkit fixture,
 * whose layout is one tidy line per row. Real CAMS/KFintech statements wrap
 * differently, and when a regex misses there is nothing in the logs to say which
 * one — the parse just yields an empty statement. This runs each regex against
 * the real text and prints the hit counts, plus a redacted sample of the lines
 * around the first scheme block so the true layout can be seen.
 *
 * The password is read from a hidden prompt and the PDF never leaves the
 * machine. Output is redacted by default: every digit becomes 9, and PANs and
 * email addresses are dropped entirely, so the shape of a line survives but its
 * values do not. Fund and AMC names are kept, since the parser's behaviour
 * depends on them — read the file before sharing it.
 *
 *   npm run cas:layout -- /path/to/statement.pdf
 *   npm run cas:layout -- /path/to/statement.pdf --out report.txt
 */
async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const stdout = process.stdout as NodeJS.WriteStream & { _writeToOutput?: unknown };
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = function (s: string) {
    if (s.includes(question)) stdout.write(s);
  };
  const answer = await new Promise<string>((res) => rl.question(question, res));
  rl.close();
  process.stdout.write('\n');
  return answer;
}

/** Shape-preserving redaction: keep the layout, discard the values. */
function redact(line: string): string {
  return line
    .replace(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/g, '[PAN]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[EMAIL]')
    .replace(/\d/g, '9');
}

// The extractor's own patterns, kept in step with common-extractor.ts.
const PATTERNS: { label: string; re: RegExp; note: string }[] = [
  { label: 'AMC line', re: /^(.+?Mutual Fund)\b/i, note: 'names the AMC' },
  {
    label: 'folio line (CAMS)',
    re: /folio\s*no[.:]?\s*([0-9][0-9/\s]*[0-9]|[0-9]+)/i,
    note: 'opens a folio — 0 here means 0 folios parsed',
  },
  {
    label: 'folio line (KFintech)',
    re: /folio\s*(?:no|number)[.:]?\s*([0-9][0-9/\s]*[0-9]|[0-9]+)/i,
    note: 'KFintech spelling',
  },
  {
    label: 'ISIN line',
    re: /ISIN[:\s]+([A-Z]{2}[A-Z0-9]{9}\d)/i,
    note: 'opens a scheme — must follow a folio line to count',
  },
  { label: 'opening balance', re: /opening\s+unit\s+balance[:\s]+([\d,]+\.\d+)/i, note: '' },
  { label: 'closing balance', re: /closing\s+unit\s+balance[:\s]+([\d,]+\.\d+)/i, note: 'closes a scheme' },
  {
    label: 'NAV on <date>',
    re: /nav\s+on\s+(\d{2}-[A-Za-z]{3}-\d{4})\s*:?\s*(?:inr)?\s*([\d,]+\.\d+)/i,
    note: 'supplies as_of + closing NAV',
  },
  {
    label: 'transaction row',
    re: /^(\d{2}-[A-Za-z]{3}-\d{4})\s+(.*)$/,
    note: 'date-prefixed ledger row',
  },
];

const PERIOD_RE = /(\d{2}-[A-Za-z]{3}-\d{4})\s*(?:to|-)\s*(\d{2}-[A-Za-z]{3}-\d{4})/i;

/** Regroup positioned text items into lines — identical to pdf-text.extractor. */
function itemsToText(items: { str: string; transform: number[] }[]): string {
  const rows = new Map<number, { x: number; str: string }[]>();
  for (const it of items) {
    if (!it.str) continue;
    const y = Math.round(it.transform[5]);
    const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
    const bucket = rows.get(key) ?? [];
    bucket.push({ x: it.transform[4], str: it.str });
    rows.set(key, bucket);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, cells]) =>
      cells.sort((a, b) => a.x - b.x).map((c) => c.str).join(' ').replace(/\s+/g, ' ').trim(),
    )
    .join('\n');
}

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error('usage: npm run cas:layout -- /path/to/statement.pdf [--out report.txt]');
  const outIdx = process.argv.indexOf('--out');
  const outPath = outIdx > 0 ? process.argv[outIdx + 1] : null;

  const data = readFileSync(path);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const password = await prompt('statement password (hidden): ');

  let doc;
  for (const candidate of [password, password.trim(), password.trim().toUpperCase()]) {
    try {
      doc = await pdfjs.getDocument({
        data: new Uint8Array(data),
        password: candidate,
        isEvalSupported: false,
        useSystemFonts: true,
      }).promise;
      break;
    } catch {
      /* try the next spelling */
    }
  }
  if (!doc) throw new Error('Could not open the PDF — run `npm run cas:check` first.');

  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(itemsToText(content.items as { str: string; transform: number[] }[]));
  }
  await doc.destroy();

  const lines = pages.join('\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  const say = (s = '') => out.push(s);

  say(`pages            : ${doc.numPages}`);
  say(`non-empty lines  : ${lines.length}`);

  const head = pages.slice(0, 2).join('\n').toLowerCase();
  const cams = /\bcams\b|computer age management|camsonline|cams mailback/.exec(head);
  const kfin = /kfintech|kfin technologies|karvy|kfinkart|mfs\.kfintech/.exec(head);
  say(`registrar        : cams=${cams ? `@${cams.index}` : 'no'} kfintech=${kfin ? `@${kfin.index}` : 'no'}`);

  const period = PERIOD_RE.exec(pages.slice(0, 2).join('\n'));
  say(`period header    : ${period ? `${period[1]} .. ${period[2]}` : 'NOT MATCHED (as_of falls back to NAV lines)'}`);
  say();
  say('pattern hit counts (0 on a required pattern is the break):');
  for (const { label, re, note } of PATTERNS) {
    const hits = lines.filter((l) => re.test(l)).length;
    say(`  ${hits.toString().padStart(5)}  ${label.padEnd(22)} ${note}`);
  }

  // The lines around the first ISIN show the real folio → scheme header shape,
  // which is what the folio and scheme regexes have to be written against.
  const isinAt = lines.findIndex((l) => /ISIN[:\s]+[A-Z]{2}[A-Z0-9]{9}\d/i.test(l));
  const anchor = isinAt >= 0 ? isinAt : lines.findIndex((l) => /folio/i.test(l));
  say();
  if (anchor >= 0) {
    say(`first scheme block, redacted (lines ${Math.max(0, anchor - 12)}..${anchor + 14}):`);
    for (let i = Math.max(0, anchor - 12); i < Math.min(lines.length, anchor + 15); i++) {
      say(`  ${i.toString().padStart(5)} | ${redact(lines[i])}`);
    }
  } else {
    say('no ISIN or folio line anywhere — first 40 lines, redacted:');
    for (let i = 0; i < Math.min(40, lines.length); i++) {
      say(`  ${i.toString().padStart(5)} | ${redact(lines[i])}`);
    }
  }

  const report = out.join('\n');
  if (outPath) {
    writeFileSync(outPath, report + '\n');
    console.log(`Wrote redacted layout report to ${outPath}`);
  } else {
    console.log(report);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
