import { Injectable } from '@nestjs/common';
import { ParseError } from './parse-error';
import type { PdfText } from './types';

/**
 * Passwords to try, in order. A CAS password copy-pasted from the statement
 * email often carries a trailing newline or a stray leading/trailing space,
 * which pdfjs rejects. CAS passwords are alphanumeric with no surrounding
 * whitespace, so we try the value verbatim first (preserving any legitimate
 * internal spaces) and fall back to the trimmed form.
 */
export function passwordCandidates(password: string): string[] {
  return [password, password?.trim()].filter(
    (p, i, a) => p != null && a.indexOf(p) === i,
  );
}

/**
 * Decrypt a password-protected CAS and extract text, one string per page.
 * pdfjs is loaded via dynamic import (ESM legacy build) and kept external from
 * the bundle. Text items are regrouped into lines by vertical position so the
 * row parser sees statement rows intact.
 */
@Injectable()
export class PdfTextExtractor {
  async extract(data: Buffer, password: string): Promise<PdfText> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const doc = await this.open(pdfjs, data, password);

    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(itemsToText(content.items as TextItem[]));
    }
    await doc.destroy();
    return { pages };
  }

  /**
   * Open the (usually encrypted) PDF. pdfjs handles RC4 and AES-128/256, so a
   * correct password normally works — but a password copy-pasted from the CAS
   * email often carries a trailing newline or stray space, which pdfjs rejects.
   * CAS passwords are alphanumeric with no surrounding whitespace, so we try the
   * password verbatim first (preserving any legitimate internal spaces) and, only
   * if that's rejected, retry trimmed. The pdfjs code (1 = no password reached the
   * decryptor, 2 = wrong password) is preserved in the error for diagnosis.
   */
  private async open(
    pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs'),
    data: Buffer,
    password: string,
  ) {
    let lastCode: number | undefined;

    for (const candidate of passwordCandidates(password)) {
      try {
        return await pdfjs.getDocument({
          data: new Uint8Array(data),
          password: candidate,
          isEvalSupported: false,
          useSystemFonts: true,
        }).promise;
      } catch (err: unknown) {
        const e = err as { name?: string; code?: number };
        if (e?.name !== 'PasswordException') {
          throw new ParseError('ERR_ENCRYPTED', 'Unsupported PDF encryption.');
        }
        lastCode = e.code; // 1 = NEED_PASSWORD, 2 = INCORRECT_PASSWORD
      }
    }

    throw new ParseError(
      'ERR_PASSWORD',
      lastCode === 1
        ? 'No password supplied for an encrypted PDF.'
        : 'Incorrect PDF password (after trimming whitespace).',
    );
  }
}

interface TextItem {
  str: string;
  transform: number[]; // [a,b,c,d,x,y]
  hasEOL?: boolean;
}

/** Regroup positioned text items into lines (by y), left-to-right (by x). */
function itemsToText(items: TextItem[]): string {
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
    .sort((a, b) => b[0] - a[0]) // top of page first
    .map(([, cells]) =>
      cells
        .sort((a, b) => a.x - b.x)
        .map((c) => c.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .join('\n');
}
