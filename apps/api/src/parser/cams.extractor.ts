import { extractStatement, type ExtractorOptions } from './common-extractor';
import type { ParsedStatement, PdfText } from './types';

/** CAMS statement conventions layered on the shared extraction core. */
const CAMS_OPTS: ExtractorOptions = {
  amcLine: /^(.+?Mutual Fund)\b/i,
  folioLine: /folio\s*no[.:]?\s*([0-9][0-9/\s]*[0-9]|[0-9]+)/i,
};

export function extractCams(pdf: PdfText): ParsedStatement {
  return extractStatement(pdf, 'CAMS', CAMS_OPTS);
}
