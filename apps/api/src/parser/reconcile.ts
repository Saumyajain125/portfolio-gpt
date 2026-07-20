import type { ParseWarning } from '../database/entities';
import { signedUnits, type ParsedStatement } from './types';

const UNIT_TOLERANCE = 0.01; // PRD §11.1 step 5

/**
 * Recompute closing units per (folio, scheme) from the transaction ledger and
 * compare against the stated closing balance. Mismatches beyond 0.01 units are
 * surfaced as warnings — never silently accepted (PRD §11.1, ERR_RECONCILE).
 */
export function reconcile(statement: ParsedStatement): ParseWarning[] {
  const warnings: ParseWarning[] = [];

  for (const folio of statement.folios) {
    for (const scheme of folio.schemes) {
      const computed = scheme.transactions.reduce(
        (sum, txn) => sum + signedUnits(txn),
        0,
      );
      const diff = Math.abs(computed - scheme.closingUnits);
      if (diff > UNIT_TOLERANCE) {
        warnings.push({
          code: 'ERR_RECONCILE',
          detail:
            `Folio ${folio.folioNo} / ${scheme.rawName}: ledger units ` +
            `${computed.toFixed(4)} vs stated ${scheme.closingUnits.toFixed(4)} ` +
            `(diff ${diff.toFixed(4)}).`,
        });
      }
    }
  }
  return warnings;
}
