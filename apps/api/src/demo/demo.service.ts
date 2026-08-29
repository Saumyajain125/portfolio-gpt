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
 * The demo portfolio is written under a document with this sentinel s3_key, so
 * demo-origin rows stay distinguishable from an uploaded statement's. Folios
 * cascade from the document and holdings/transactions from the folio, so
 * deleting it removes the whole demo portfolio and nothing else.
 */
export const DEMO_S3_KEY = 'demo';

/**
 * Loads the synthetic demo portfolio into a session user's account (FR-30).
 *
 * Demo and real data must never commingle: the tools read a single `MAX(as_of)`
 * per user, so a demo holding sitting alongside an uploaded one silently answers
 * questions from a blend of the two. Seeding therefore clears prior *demo* rows
 * only, and PortfolioWriter drops the demo portfolio when a real statement lands.
 */
@Injectable()
export class DemoService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async seed(userId: string): Promise<DemoSeedResult> {
    await this.db.transaction(async (tx) => {
      // Scoped to the demo document. This previously deleted every folio,
      // holding and transaction the user owned, so loading the demo destroyed
      // a real uploaded portfolio outright.
      await tx.query('DELETE FROM documents WHERE user_id = $1 AND s3_key = $2', [
        userId,
        DEMO_S3_KEY,
      ]);

      const docId = randomUUID();
      await tx.query(
        `INSERT INTO documents (id, user_id, s3_key, file_hash, status, registrar, statement_to)
         VALUES ($1, $2, '${DEMO_S3_KEY}', $3, 'PARSED', 'CAMS', $4)`,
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

  /**
   * Remove the demo portfolio, leaving anything uploaded untouched (FR-30).
   *
   * Seeding was reversible only by uploading a real statement, which is not a
   * step someone exploring the demo should have to take to get back to an empty
   * account — and while the demo sat there, every answer was about synthetic
   * positions. Deleting the sentinel document cascades its folios, holdings and
   * transactions; a user who never seeded has nothing to delete.
   */
  async clear(userId: string): Promise<{ removed: boolean }> {
    const result = await this.db.query(
      'DELETE FROM documents WHERE user_id = $1 AND s3_key = $2',
      [userId, DEMO_S3_KEY],
    );
    // pg returns [rows, rowCount] for DELETE through TypeORM's raw query.
    const rowCount = Array.isArray(result) ? Number(result[1] ?? 0) : 0;
    return { removed: rowCount > 0 };
  }

  /** True when the user's current portfolio came from the demo seed. */
  async isDemo(userId: string): Promise<boolean> {
    const rows = await this.db.query(
      `SELECT 1 FROM documents WHERE user_id = $1 AND s3_key = $2 LIMIT 1`,
      [userId, DEMO_S3_KEY],
    );
    return rows.length > 0;
  }
}
