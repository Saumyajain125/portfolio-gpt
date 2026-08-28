import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Folio, Holding, Transaction } from '../database/entities';
import { signedAmount, type ParsedStatement } from '../parser/types';

export interface WriteResult {
  folioCount: number;
  holdingCount: number;
  transactionCount: number;
  skippedSchemes: string[];
}

function externalRef(
  userId: string,
  folioNo: string,
  schemeCode: string,
  date: string,
  type: string,
  amount: number,
  units: number,
): string {
  // Scoped by userId: external_ref is globally unique, so two users uploading the
  // same statement must not collide. Idempotency is still per-user.
  //
  // schemeCode is part of the identity: one folio commonly holds several schemes,
  // and a same-day same-type row of equal amount and units in two of them is not
  // a duplicate. Without it the ON CONFLICT DO NOTHING below silently discarded
  // the second transaction.
  return createHash('sha1')
    .update([userId, folioNo, schemeCode, date, type, amount, units].join('|'))
    .digest('hex');
}

/**
 * Persist a parsed statement all-or-nothing (PRD §16.2). Upserts make re-upload
 * idempotent: folios on (user_id, folio_no), holdings on (folio_id, scheme_code,
 * as_of), transactions on external_ref. Schemes that didn't normalise to a code
 * are skipped and reported (FK integrity) rather than dropped silently.
 */
@Injectable()
export class PortfolioWriter {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async write(
    userId: string,
    documentId: string,
    statement: ParsedStatement,
  ): Promise<WriteResult> {
    const asOf = statement.asOf ?? statement.statementTo;
    const result: WriteResult = {
      folioCount: 0,
      holdingCount: 0,
      transactionCount: 0,
      skippedSchemes: [],
    };

    await this.dataSource.transaction(async (tx) => {
      for (const folio of statement.folios) {
        const folioRow = await tx
          .getRepository(Folio)
          .createQueryBuilder()
          .insert()
          .values({
            userId,
            documentId,
            folioNo: folio.folioNo,
            amc: folio.amc,
          })
          .orUpdate(['document_id', 'amc'], ['user_id', 'folio_no'])
          .returning('id')
          .execute();
        const folioId: string =
          folioRow.raw[0]?.id ??
          (
            await tx.getRepository(Folio).findOneOrFail({
              where: { userId, folioNo: folio.folioNo },
            })
          ).id;
        result.folioCount++;

        for (const scheme of folio.schemes) {
          if (!scheme.schemeCode) {
            result.skippedSchemes.push(scheme.rawName);
            continue;
          }

          if (asOf) {
            await tx
              .getRepository(Holding)
              .createQueryBuilder()
              .insert()
              .values({
                userId,
                folioId,
                schemeCode: scheme.schemeCode,
                units: scheme.closingUnits.toFixed(4),
                nav: (scheme.closingNav ?? 0).toFixed(4),
                asOf,
              })
              .orUpdate(['units', 'nav'], ['folio_id', 'scheme_code', 'as_of'])
              .execute();
            result.holdingCount++;
          }

          for (const txn of scheme.transactions) {
            await tx
              .getRepository(Transaction)
              .createQueryBuilder()
              .insert()
              .values({
                userId,
                folioId,
                schemeCode: scheme.schemeCode,
                txnDate: txn.date,
                txnType: txn.type,
                amount: signedAmount(txn).toFixed(2),
                units: txn.units.toFixed(4),
                nav: txn.nav != null ? txn.nav.toFixed(4) : null,
                externalRef: externalRef(
                  userId,
                  folio.folioNo,
                  scheme.schemeCode,
                  txn.date,
                  txn.type,
                  txn.amount,
                  txn.units,
                ),
              })
              .orIgnore() // ON CONFLICT (external_ref) DO NOTHING — idempotent
              .execute();
            result.transactionCount++;
          }
        }
      }
    });

    return result;
  }
}
