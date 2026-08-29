import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

/**
 * Diagnose a CAS that the app rejects with ERR_PASSWORD, isolating pdfjs from
 * the upload path. Reports which spelling of the password pdfjs accepts, if any.
 *
 * The password is read from a hidden prompt — never an argument — so it stays
 * out of shell history, process listings and logs. Nothing is printed but the
 * verdict.
 *
 *   npm run cas:check -- /path/to/statement.pdf
 */
async function prompt(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const stdout = process.stdout as NodeJS.WriteStream & { _writeToOutput?: unknown };
  // Suppress echo so the password is not shown or scrolled back to.
  (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = function (s: string) {
    if (s.includes(question)) stdout.write(s);
  };
  const answer = await new Promise<string>((res) => rl.question(question, res));
  rl.close();
  process.stdout.write('\n');
  return answer;
}

/** Spellings worth trying. CAMS/KFintech passwords are the PAN, uppercase. */
function candidates(raw: string): { label: string; value: string }[] {
  const out = [
    { label: 'as typed', value: raw },
    { label: 'trimmed', value: raw.trim() },
    { label: 'uppercased', value: raw.trim().toUpperCase() },
    { label: 'lowercased', value: raw.trim().toLowerCase() },
    { label: 'spaces removed', value: raw.replace(/\s+/g, '') },
    { label: 'empty (owner-password-only file)', value: '' },
  ];
  const seen = new Set<string>();
  return out.filter((c) => !seen.has(c.value) && seen.add(c.value));
}

async function main(): Promise<void> {
  const path = process.argv[2];
  if (!path) throw new Error('usage: npm run cas:check -- /path/to/statement.pdf');

  const data = readFileSync(path);
  const head = data.subarray(0, 8).toString('latin1');
  const text = data.toString('latin1');
  const v = text.match(/\/V\s+(\d+)/)?.[1];
  const r = text.match(/\/R\s+(\d+)/)?.[1];
  console.log(`file      : ${data.length} bytes, header ${head.replace(/[^\x20-\x7e]/g, '.')}`);
  console.log(`encrypted : ${/\/Encrypt/.test(text) ? `yes (V=${v ?? '?'} R=${r ?? '?'})` : 'no'}`);

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const password = await prompt('statement password (hidden): ');

  for (const { label, value } of candidates(password)) {
    try {
      const doc = await pdfjs.getDocument({
        data: new Uint8Array(data),
        password: value,
        isEvalSupported: false,
        useSystemFonts: true,
      }).promise;
      const page = await doc.getPage(1);
      const items = (await page.getTextContent()).items.length;
      await doc.destroy();
      console.log(`\n✅ opened with: ${label}  (${doc.numPages} pages, ${items} text items on page 1)`);
      if (label !== 'as typed' && label !== 'trimmed') {
        console.log('   The app tries "as typed" and "trimmed" only — this is a real gap.');
      }
      return;
    } catch (err) {
      const e = err as { name?: string; code?: number; message?: string };
      const why =
        e?.name === 'PasswordException'
          ? e.code === 1
            ? 'no password reached the decryptor'
            : 'rejected'
          : `${e?.name}: ${e?.message?.slice(0, 60)}`;
      console.log(`   ✗ ${label.padEnd(34)} ${why}`);
    }
  }
  console.log(
    '\n❌ No spelling opened the file. The password does not match this PDF, or\n' +
      '   pdfjs cannot handle its encryption. Check the exact string your\n' +
      '   registrar sent — CAMS/KFintech use the PAN in uppercase.',
  );
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
