import type { TxnType } from '../database/entities';

/**
 * Map a statement transaction description to a canonical type. Order matters:
 * more specific patterns (SIP, switch, reinvest) are tested before generic ones.
 * Returns null for descriptions we intentionally skip (e.g. opening balance).
 */
export function classifyTransaction(description: string): TxnType | null {
  const d = description.toLowerCase();

  if (/stamp\s*duty/.test(d)) return 'STAMP_DUTY';
  if (/\bstt\b|securities transaction tax/.test(d)) return 'STT_TAX';

  if (/switch[-\s]*out|switch\s*over\s*out/.test(d)) return 'SWITCH_OUT';
  if (/switch[-\s]*in/.test(d)) return 'SWITCH_IN';

  if (/(dividend|idcw).*rein|rein.*(dividend|idcw)/.test(d)) {
    return 'DIVIDEND_REINVEST';
  }
  if (/dividend|idcw|payout/.test(d)) return 'DIVIDEND_PAYOUT';

  if (/redemption|redeem|sell/.test(d)) return 'REDEMPTION';

  if (/sip|systematic\s*investment/.test(d)) return 'PURCHASE_SIP';
  if (/purchase|investment|subscription|buy/.test(d)) return 'PURCHASE';

  return null;
}
