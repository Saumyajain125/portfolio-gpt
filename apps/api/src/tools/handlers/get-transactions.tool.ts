import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  getTransactionsInput,
  type GetTransactionsInput,
  type GetTransactionsResult,
} from 'shared';
import { Transaction } from '../../database/entities';
import { num, round2, round4 } from '../math/money';
import type { ToolContext, ToolDefinition } from '../tool.types';

const PAGE_LIMIT = 200; // Q-4: cap rows to protect the context window.

/** TOOL-2 — the transaction ledger, paginated with a summary line. User-scoped. */
@Injectable()
export class GetTransactionsTool
  implements ToolDefinition<GetTransactionsInput, GetTransactionsResult>
{
  readonly name = 'get_transactions' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = getTransactionsInput;

  constructor(
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
  ) {}

  handler = async (
    args: GetTransactionsInput,
    ctx: ToolContext,
  ): Promise<GetTransactionsResult> => {
    const base = this.transactions
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId: ctx.userId }); // FR-13 scoping
    if (args.scheme_code) base.andWhere('t.scheme_code = :sc', { sc: args.scheme_code });
    if (args.from) base.andWhere('t.txn_date >= :from', { from: args.from });
    if (args.to) base.andWhere('t.txn_date <= :to', { to: args.to });
    if (args.txn_type) base.andWhere('t.txn_type = :tt', { tt: args.txn_type });

    const totals = await base
      .clone()
      .select('COUNT(*)', 'count')
      .addSelect('COALESCE(SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END), 0)', 'invested')
      .addSelect('COALESCE(SUM(CASE WHEN t.amount > 0 THEN t.amount ELSE 0 END), 0)', 'redeemed')
      .getRawOne<{ count: string; invested: string; redeemed: string }>();

    const totalCount = Number(totals?.count ?? 0);
    const rows = await base
      .clone()
      .select([
        't.txn_date AS txn_date',
        't.scheme_code AS scheme_code',
        't.txn_type AS txn_type',
        't.amount AS amount',
        't.units AS units',
        't.nav AS nav',
      ])
      .orderBy('t.txn_date', 'DESC')
      .limit(PAGE_LIMIT)
      .getRawMany();

    return {
      rows: rows.map((r) => ({
        txn_date: r.txn_date,
        scheme_code: r.scheme_code,
        txn_type: r.txn_type,
        amount: round2(num(r.amount)),
        units: r.units == null ? null : round4(num(r.units)),
        nav: r.nav == null ? null : round4(num(r.nav)),
      })),
      total_count: totalCount,
      truncated: totalCount > PAGE_LIMIT,
      sum_invested: round2(num(totals?.invested)),
      sum_redeemed: round2(num(totals?.redeemed)),
    };
  };
}
