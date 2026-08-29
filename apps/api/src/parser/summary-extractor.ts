import { amcFromSchemeName } from './amc';
import { parseCasDate, parseIndianNumber } from './numbers';
import { cleanSchemeName, normaliseFolioNo } from './text';
import type {
  ParsedFolio,
  ParsedScheme,
  ParsedStatement,
  PdfText,
  Registrar,
} from './types';

/**
 * Extractor for the "Consolidated Account Summary" — the short holdings-only CAS
 * that CAMS and KFintech issue jointly against an email address.
 *
 * It is a different document from the detailed CAS the folio/ledger extractor
 * reads: there are no folio headers, no scheme blocks, no opening/closing unit
 * balances and no transaction ledger at all. It is one table, one row per
 * holding:
 *
 *   Folio No. ISIN Scheme Name Cost Value Unit Balance NAV Date NAV Market Value Registrar
 *   32299490/68 INF179KA1RW5 HACG1G - HDFC Small Cap Fund - Direct 90,500.000 591.427 28-Aug-2026 161.226 95,353.41 CAMS
 *   Growth Plan (Demat)
 *
 * Every pattern the detailed extractor looks for scores zero here, which is why
 * uploading one produced an empty statement. Positions, units, NAV and valuation
 * date are all present, so it yields holdings — it just cannot yield history, so
 * transaction-based answers (XIRR, contributions) are unavailable from it.
 */
const SUMMARY_MARKER = /consolidated account summary/i;
const TABLE_HEADER = /folio\s*no\.?\s+isin\s+scheme\s+name/i;
const AS_ON = /as\s+on\s+(\d{2}-[A-Za-z]{3}-\d{4})/i;

/** Folio, ISIN, then everything else on the row. */
const ROW = /^([0-9][0-9A-Za-z/-]*(?:\s*\/\s*[0-9A-Za-z]+)?)\s+([A-Z]{2}[A-Z0-9]{9}\d)\s+(.+)$/;

/**
 * The numeric tail of a row, anchored at the end so the scheme name — which
 * contains spaces, dashes and brackets — is whatever precedes it.
 * cost, units, NAV date, NAV, market value, servicing registrar.
 */
const ROW_TAIL =
  /^(.*?)\s+([\d,]+\.\d{2,4})\s+([\d,]+\.\d{2,4})\s+(\d{2}-[A-Za-z]{3}-\d{4})\s+([\d,]+\.\d{2,4})\s+([\d,]+\.\d{2})\s+(CAMS|KFINTECH|KFIN)\s*$/i;

/** RTA product code the summary prefixes to the scheme name ("HACG1G - ..."). */
const PRODUCT_CODE = /^[A-Z0-9]{3,12}\s*-\s*/;

/** Lines that end the table or carry no scheme text. */
const TOTAL_ROW = /^total\b/i;
const NOISE =
  /^\(inr\)|^page\s+\d+\s+of\s+\d+|^cams[a-z]*-\d|^version\s*:|^loads?\s+and\s+fees/i;

/** True when this PDF is a summary statement rather than a detailed CAS. */
export function isSummaryStatement(pdf: PdfText): boolean {
  const text = pdf.pages.join('\n');
  return SUMMARY_MARKER.test(text) && TABLE_HEADER.test(text);
}

function tidyName(parts: string[]): string {
  return cleanSchemeName(parts.join(' '));
}

export function extractSummary(pdf: PdfText, registrar: Registrar): ParsedStatement {
  const lines = pdf.pages
    .join('\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // One folio may hold more than one scheme, so rows are grouped by folio number
  // rather than each row becoming its own folio.
  const byFolio = new Map<string, ParsedFolio>();
  const order: string[] = [];
  let current: ParsedScheme | null = null;
  /** Name fragments still arriving on continuation lines. */
  let nameParts: string[] = [];
  let inTable = false;

  const finish = () => {
    if (current) current.rawName = tidyName(nameParts);
    current = null;
    nameParts = [];
  };

  for (const line of lines) {
    if (TABLE_HEADER.test(line)) {
      inTable = true;
      continue;
    }
    if (!inTable) continue;

    if (TOTAL_ROW.test(line)) {
      finish();
      inTable = false; // page 2 is notes; a further table would re-open on its header
      continue;
    }
    if (NOISE.test(line)) continue;

    const rowM = ROW.exec(line);
    const tailM = rowM ? ROW_TAIL.exec(rowM[3]) : null;

    if (rowM && tailM) {
      finish();

      const folioNo = normaliseFolioNo(rowM[1]);
      const scheme: ParsedScheme = {
        rawName: '', // completed by finish() once continuation lines are in
        isin: rowM[2].toUpperCase(),
        schemeCode: null,
        // A summary carries no ledger: opening equals closing, and the absence of
        // transactions is what tells reconcile() there is nothing to check.
        openingUnits: parseIndianNumber(tailM[3]),
        closingUnits: parseIndianNumber(tailM[3]),
        closingNav: parseIndianNumber(tailM[5]),
        closingNavDate: parseCasDate(tailM[4]),
        transactions: [],
      };

      nameParts = [tailM[1].replace(PRODUCT_CODE, '')];

      const folio = byFolio.get(folioNo);
      if (folio) {
        folio.schemes.push(scheme);
      } else {
        byFolio.set(folioNo, { folioNo, amc: 'Unknown', schemes: [scheme] });
        order.push(folioNo);
      }
      current = scheme;
      continue;
    }

    // Not a row: the rest of the previous row's scheme name, wrapped.
    if (current) nameParts.push(line);
  }
  finish();

  const folios = order.map((k) => byFolio.get(k)!);

  // The AMC has no column of its own here; it is recovered from the scheme name
  // once the wrapped fragments have been joined.
  for (const folio of folios) {
    const amc = folio.schemes.map((s) => amcFromSchemeName(s.rawName)).find(Boolean);
    if (amc) folio.amc = amc;
  }

  const navDates = folios
    .flatMap((f) => f.schemes)
    .map((s) => s.closingNavDate)
    .filter((d): d is string => d != null)
    .sort();

  const asOnM = AS_ON.exec(pdf.pages[0] ?? '');
  const asOn = asOnM ? parseCasDate(asOnM[1]) : null;

  return {
    registrar,
    statementFrom: null, // a summary states a position, not a period
    statementTo: asOn,
    // Holdings are valued at the NAV date printed per row, which trails the
    // "As on" date by a day or so; that is the date the units are worth this.
    asOf: navDates[navDates.length - 1] ?? asOn,
    folios,
  };
}
