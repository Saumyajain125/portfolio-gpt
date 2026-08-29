import { extractStatement, type ExtractorOptions } from './common-extractor';
import type { ParsedStatement, PdfText } from './types';

/**
 * KFintech statements share the folio → scheme → ledger → closing structure
 * after text extraction; folio labels sometimes read "Folio Number".
 */
const KFINTECH_OPTS: ExtractorOptions = {
  amcLine: /^(.+?Mutual Fund)\b/i,
  folioLine: /folio\s*(?:no|number)[.:]?\s*(\d+(?:\s*[/-]\s*[0-9A-Za-z]+)?)/i,
};

export function extractKfintech(pdf: PdfText): ParsedStatement {
  return extractStatement(pdf, 'KFINTECH', KFINTECH_OPTS);
}
