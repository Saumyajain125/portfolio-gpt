import { extractStatement, type ExtractorOptions } from './common-extractor';
import type { ParsedStatement, PdfText } from './types';

/**
 * CAMS statement conventions layered on the shared extraction core.
 *
 * The folio pattern takes a digit run and, optionally, one "/NN" suffix. It used
 * to accept any run of digits, slashes and spaces, which on a real statement —
 * where the folio line continues "… PAN: ABCDE1234F  KYC: OK" — ran past the
 * folio and into the trailing columns.
 */
const CAMS_OPTS: ExtractorOptions = {
  amcLine: /^(.+?Mutual Fund)\b/i,
  folioLine: /folio\s*no[.:]?\s*(\d+(?:\s*[/-]\s*[0-9A-Za-z]+)?)/i,
};

export function extractCams(pdf: PdfText): ParsedStatement {
  return extractStatement(pdf, 'CAMS', CAMS_OPTS);
}
