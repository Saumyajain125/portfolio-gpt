import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  DEMO_AS_OF,
  DEMO_HOLDINGS,
  DEMO_TXNS,
} from './demo-portfolio';

export interface DemoSeedResult {
  holdingsCount: number;
  asOf: string;
}

function externalRef(userId: string, folioNo: string, date: string, type: string, amount: number, units: number): string {
  return createHash('sha1').update([userId, folioNo, date, type, amount, units].join('|')).digest('hex');
}

/**
 * Loads the synthetic demo portfolio into a session user's account (FR-30).
 * Idempotent: clears any prior demo data for that user first, so re-seeding is
 * safe. A synthetic document row satisfies the folio → document FK.
 */
@Injectable()
export class DemoService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async seed(userId: string): Promise<DemoSeedResult> {
    await this.db.transaction(async (tx) => {
      await tx.query('DELETE FROM transactions WHERE user_id = $1', [userId]);
      await tx.query('DELETE FROM holdings WHERE user_id = $1', [userId]);
      await tx.query('DELETE FROM folios WHERE user_id = $1', [userId]);

      const docId = randomUUID();
      await tx.query(
        `INSERT INTO documents (id, user_id, s3_key, file_hash, status, registrar, statement_to)
         VALUES ($1, $2, 'demo', $3, 'PARSED', 'CAMS', $4)`,
        [docId, userId, `demo-${userId}`, DEMO_AS_OF],
      );

      const folioIds = new Map<string, string>();
      for (const h of DEMO_HOLDINGS) {
        if (!folioIds.has(h.folioNo)) {
          const id = randomUUID();
          await tx.query(
            `INSERT INTO folios (id, user_id, document_id, folio_no, amc) VALUES ($1,$2,$3,$4,$5)
             ON CONFLICT (user_id, folio_no) DO UPDATE SET document_id = EXCLUDED.document_id
             RETURNING id`,
            [id, userId, docId, h.folioNo, h.amc],
          );
          folioIds.set(h.folioNo, id);
        }
        await tx.query(
          `INSERT INTO holdings (user_id, folio_id, scheme_code, units, nav, as_of) VALUES ($1,$2,$3,$4,$5,$6)`,
          [userId, folioIds.get(h.folioNo), h.schemeCode, h.units.toFixed(4), h.nav.toFixed(4), DEMO_AS_OF],
        );
      }

      for (const t of DEMO_TXNS) {
        await tx.query(
          `INSERT INTO transactions (user_id, folio_id, scheme_code, txn_date, txn_type, amount, units, nav, external_ref)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (external_ref) DO NOTHING`,
          [
            userId,
            folioIds.get(t.folioNo),
            t.schemeCode,
            t.date,
            t.type,
            t.amount.toFixed(2),
            t.units.toFixed(4),
            t.nav.toFixed(4),
            externalRef(userId, t.folioNo, t.date, t.type, t.amount, t.units),
          ],
        );
      }
    });

    return { holdingsCount: DEMO_HOLDINGS.length, asOf: DEMO_AS_OF };
  }
}
