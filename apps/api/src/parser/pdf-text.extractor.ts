import { Injectable } from '@nestjs/common';
import { ParseError } from './parse-error';
import type { PdfText } from './types';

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
    let doc;
    try {
      doc = await pdfjs.getDocument({
        data: new Uint8Array(data),
        password,
        isEvalSupported: false,
        useSystemFonts: true,
      }).promise;
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name;
      if (name === 'PasswordException') {
        throw new ParseError('ERR_PASSWORD', 'Wrong or missing PDF password.');
      }
      throw new ParseError('ERR_ENCRYPTED', 'Unsupported PDF encryption.');
    }

    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      pages.push(itemsToText(content.items as TextItem[]));
    }
    await doc.destroy();
    return { pages };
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
