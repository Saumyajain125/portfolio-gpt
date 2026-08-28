import { parseCasDate, parseIndianNumber } from './numbers';
import { classifyTransaction } from './txn-type';
import type {
  ParsedFolio,
  ParsedScheme,
  ParsedStatement,
  ParsedTransaction,
  PdfText,
  Registrar,
} from './types';

export interface ExtractorOptions {
  /** Line that names the current AMC, e.g. "HDFC Mutual Fund". */
  amcLine: RegExp;
  /** Line that starts a folio; capture group 1 = folio number. */
  folioLine: RegExp;
}

const ISIN_RE = /ISIN[:\s]+([A-Z]{2}[A-Z0-9]{9}\d)/i;
const OPENING_RE =
  /opening\s+unit\s+balance[:\s]+([\d,]+\.\d+)/i;
const CLOSING_RE =
  /closing\s+unit\s+balance[:\s]+([\d,]+\.\d+)/i;
const CLOSING_NAV_RE =
  /nav\s+on\s+\d{2}-[A-Za-z]{3}-\d{4}\s*:?\s*(?:inr)?\s*([\d,]+\.\d+)/i;
const PERIOD_RE =
  /(\d{2}-[A-Za-z]{3}-\d{4})\s*(?:to|-)\s*(\d{2}-[A-Za-z]{3}-\d{4})/i;
const NUMBER_TOKEN = /\(?-?[\d,]+\.\d{2,4}\)?/g;
const DATE_PREFIX = /^(\d{2}-[A-Za-z]{3}-\d{4})\s+(.*)$/;

/** Parse one transaction row; returns null for lines we can't classify. */
export function parseTransactionRow(line: string): ParsedTransaction | null {
  const m = DATE_PREFIX.exec(line.trim());
  if (!m) return null;
  const date = parseCasDate(m[1]);
  if (!date) return null;

  const rest = m[2];
  const nums = rest.match(NUMBER_TOKEN);
  if (!nums || nums.length === 0) return null;

  const firstNumIdx = rest.search(NUMBER_TOKEN);
  const description = rest.slice(0, firstNumIdx).trim();
  const type = classifyTransaction(description);
  if (!type) return null;

  const parsed = nums.map(parseIndianNumber);
  // Full row: amount, units, nav, running-balance. Cash-only rows (stamp/STT)
  // carry a single amount.
  const [amount, units, nav] =
    parsed.length >= 4
      ? [parsed[0], parsed[1], parsed[2]]
      : [parsed[0], 0, null];

  return {
    date,
    type,
    amount: Math.abs(amount),
    units: Math.abs(units),
    nav: nav != null ? Math.abs(nav) : null,
  };
}

/**
 * Three-pass extraction (PRD §11.1): walk the text as a state machine, opening
 * a folio on a folio line, a scheme on an ISIN line, and appending transaction
 * rows until the scheme's closing balance closes it.
 */
export function extractStatement(
  pdf: PdfText,
  registrar: Registrar,
  opts: ExtractorOptions,
): ParsedStatement {
  const lines = pdf.pages
    .join('\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const folios: ParsedFolio[] = [];
  let currentAmc = 'Unknown';
  let folio: ParsedFolio | null = null;
  let scheme: ParsedScheme | null = null;

  const closeScheme = () => {
    if (folio && scheme) folio.schemes.push(scheme);
    scheme = null;
  };
  const closeFolio = () => {
    closeScheme();
    if (folio && folio.schemes.length) folios.push(folio);
    folio = null;
  };

  for (const line of lines) {
    const amcM = opts.amcLine.exec(line);
    if (amcM) {
      currentAmc = amcM[1].trim();
      continue;
    }

    const folioM = opts.folioLine.exec(line);
    if (folioM) {
      closeFolio();
      folio = { folioNo: folioM[1].trim(), amc: currentAmc, schemes: [] };
      continue;
    }

    const isinM = ISIN_RE.exec(line);
    if (isinM && folio) {
      closeScheme();
      const rawName = line.slice(0, isinM.index).replace(/[-–]\s*$/, '').trim();
      scheme = {
        rawName: rawName || line.trim(),
        isin: isinM[1].toUpperCase(),
        schemeCode: null,
        openingUnits: 0,
        closingUnits: 0,
        closingNav: null,
        transactions: [],
      };
      continue;
    }

    if (scheme) {
      const openingM = OPENING_RE.exec(line);
      if (openingM) {
        scheme.openingUnits = parseIndianNumber(openingM[1]);
        continue;
      }

      const closingM = CLOSING_RE.exec(line);
      if (closingM) {
        scheme.closingUnits = parseIndianNumber(closingM[1]);
        const navM = CLOSING_NAV_RE.exec(line);
        if (navM) scheme.closingNav = parseIndianNumber(navM[1]);
        closeScheme();
        continue;
      }
      const txn = parseTransactionRow(line);
      if (txn) scheme.transactions.push(txn);
    }
  }
  closeFolio();

  const period = PERIOD_RE.exec(pdf.pages.slice(0, 2).join('\n'));
  const statementFrom = period ? parseCasDate(period[1]) : null;
  const statementTo = period ? parseCasDate(period[2]) : null;

  return {
    registrar,
    statementFrom,
    statementTo,
    asOf: statementTo,
    folios,
  };
}
