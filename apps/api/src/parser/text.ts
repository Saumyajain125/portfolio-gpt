/**
 * Text tidying shared by both CAS layouts.
 *
 * The synthetic fixtures print a scheme name and nothing else. Real statements
 * append servicing metadata to the same line — the distributor's ARN, the RTA,
 * sometimes the ISIN — none of which is part of the fund's name, and all of
 * which reaches the scheme normaliser as noise that suppresses a match.
 */
const ADVISOR = /\(\s*(?:advisor|advisers?|arn)\s*[:.]?[^)]*\)/gi;
const BARE_ARN = /\bARN\s*[-:]\s*\d+\b/gi;
const REGISTRAR_SUFFIX = /\bregistrar\s*[:.].*$/i;
const ISIN_SUFFIX = /\bisin\s*[:.]?\s*[A-Z]{2}[A-Z0-9]{9}\d.*$/i;
const DEMAT = /\((?:demat|non[- ]demat)\)/gi;

/** Scheme name as printed, minus advisor/registrar/ISIN/demat decoration. */
export function cleanSchemeName(raw: string): string {
  return raw
    .replace(ISIN_SUFFIX, ' ')
    .replace(REGISTRAR_SUFFIX, ' ')
    .replace(ADVISOR, ' ')
    .replace(BARE_ARN, ' ')
    .replace(DEMAT, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–]+|[\s\-–]+$/g, '')
    .trim();
}

/**
 * Canonical folio number. `folios` is unique on (user_id, folio_no), and the two
 * layouts print the same folio differently — "32299490/68" in the summary table,
 * "32299490 / 90" in a detailed statement. Without a single spelling, uploading
 * both statements for one folio creates two folios and double-counts it.
 */
export function normaliseFolioNo(raw: string): string {
  return raw.replace(/\s+/g, '').replace(/^[-/]+|[-/]+$/g, '');
}
