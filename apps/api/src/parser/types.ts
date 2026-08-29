import type { TxnType } from '../database/entities';

export type Registrar = 'CAMS' | 'KFINTECH';

/** Text content of a decrypted PDF, one entry per page. */
export interface PdfText {
  pages: string[];
}

export interface ParsedTransaction {
  date: string; // ISO yyyy-mm-dd
  type: TxnType;
  /** Positive magnitude as printed on the statement. */
  amount: number;
  /** Positive magnitude of units moved (0 for cash-only rows). */
  units: number;
  nav: number | null;
}

export interface ParsedScheme {
  /** Raw scheme name as printed; normalised to a scheme_code later. */
  rawName: string;
  isin: string | null;
  schemeCode: string | null; // filled by the normaliser
  /**
   * Stated "Opening Unit Balance". Non-zero whenever the statement covers a
   * period rather than the whole history of the folio, which is the common case
   * — reconciliation is against opening + ledger, not the ledger alone.
   */
  openingUnits: number;
  closingUnits: number; // stated "Closing Unit Balance"
  closingNav: number | null;
  /**
   * Valuation date from the "NAV on DD-Mon-YYYY" line, ISO. The statement header
   * period is not always parseable on a real CAS, and `as_of` decides whether a
   * holding is written at all — this is the per-scheme fallback.
   */
  closingNavDate: string | null;
  transactions: ParsedTransaction[];
}

export interface ParsedFolio {
  folioNo: string;
  amc: string;
  schemes: ParsedScheme[];
}

export interface ParsedStatement {
  registrar: Registrar;
  statementFrom: string | null;
  statementTo: string | null;
  asOf: string | null;
  folios: ParsedFolio[];
}

/** Signed-unit delta a transaction applies to a holding (for reconciliation). */
export function signedUnits(txn: ParsedTransaction): number {
  switch (txn.type) {
    case 'PURCHASE':
    case 'PURCHASE_SIP':
    case 'SWITCH_IN':
    case 'DIVIDEND_REINVEST':
      return txn.units;
    case 'REDEMPTION':
    case 'SWITCH_OUT':
      return -txn.units;
    default:
      return 0; // payouts, taxes, stamp duty move no units
  }
}

/** Investor cashflow sign for XIRR: outflows negative, inflows positive. */
export function signedAmount(txn: ParsedTransaction): number {
  switch (txn.type) {
    case 'PURCHASE':
    case 'PURCHASE_SIP':
    case 'SWITCH_IN':
      return -txn.amount;
    case 'REDEMPTION':
    case 'SWITCH_OUT':
    case 'DIVIDEND_PAYOUT':
      return txn.amount;
    default:
      return 0; // reinvestment/taxes are not external cashflows
  }
}
