import type { ParseWarning } from '../database/entities';
import { signedUnits, type ParsedStatement } from './types';

const UNIT_TOLERANCE = 0.01; // PRD §11.1 step 5

/**
 * Recompute closing units per (folio, scheme) from the transaction ledger and
 * compare against the stated closing balance. Mismatches beyond 0.01 units are
 * surfaced as warnings — never silently accepted (PRD §11.1, ERR_RECONCILE).
 *
 * The ledger is applied to the stated opening balance, not to zero. A CAS
 * usually covers a period rather than the whole history of the folio, so any
 * holding that predates `statement_from` starts non-zero; treating the ledger as
 * the entire history made every such scheme report a spurious ERR_RECONCILE.
 * (The fixtures all open at 0.000, which is why this stayed invisible.)
 */
export function reconcile(statement: ParsedStatement): ParseWarning[] {
  const warnings: ParseWarning[] = [];

  for (const folio of statement.folios) {
    for (const scheme of folio.schemes) {
      // A summary statement states positions and prints no ledger at all. There
      // is nothing to reconcile against, and checking anyway would report every
      // holding as a mismatch — the stated balance against an empty ledger.
      if (scheme.transactions.length === 0) continue;

      const computed = scheme.transactions.reduce(
        (sum, txn) => sum + signedUnits(txn),
        scheme.openingUnits,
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
