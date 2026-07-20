import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  getHoldingsInput,
  type GetHoldingsInput,
  type GetHoldingsResult,
} from 'shared';
import { Holding } from '../../database/entities';
import { round2, round4, num } from '../math/money';
import type { ToolContext, ToolDefinition } from '../tool.types';

/** TOOL-1 — current positions and their statement-date values. User-scoped. */
@Injectable()
export class GetHoldingsTool implements ToolDefinition<GetHoldingsInput, GetHoldingsResult> {
  readonly name = 'get_holdings' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = getHoldingsInput;

  constructor(
    @InjectRepository(Holding) private readonly holdings: Repository<Holding>,
  ) {}

  handler = async (
    args: GetHoldingsInput,
    ctx: ToolContext,
  ): Promise<GetHoldingsResult> => {
    const asOf = args.as_of ?? (await this.latestAsOf(ctx.userId));
    if (!asOf) return { as_of: null, holdings: [], total_value: 0 };

    const qb = this.holdings
      .createQueryBuilder('h')
      .innerJoin('schemes', 's', 's.scheme_code = h.scheme_code')
      .innerJoin('folios', 'f', 'f.id = h.folio_id')
      .select([
        'h.scheme_code AS scheme_code',
        's.name AS name',
        's.amc AS amc',
        's.category AS category',
        'f.folio_no AS folio_no',
        'h.units AS units',
        'h.nav AS nav',
        'h.current_value AS current_value',
      ])
      .where('h.user_id = :userId', { userId: ctx.userId }) // FR-13 scoping
      .andWhere('h.as_of = :asOf', { asOf });

    if (args.category) qb.andWhere('s.category = :category', { category: args.category });
    if (args.amc) qb.andWhere('s.amc ILIKE :amc', { amc: `%${args.amc}%` });

    const rows = await qb.getRawMany();
    const holdings = rows.map((r) => ({
      scheme_code: r.scheme_code,
      name: r.name,
      amc: r.amc,
      category: r.category,
      folio_no: r.folio_no,
      units: round4(num(r.units)),
      nav: round4(num(r.nav)),
      current_value: round2(num(r.current_value)),
    }));
    const total = holdings.reduce((s, h) => s + h.current_value, 0);
    return { as_of: asOf, holdings, total_value: round2(total) };
  };

  private async latestAsOf(userId: string): Promise<string | null> {
    const row = await this.holdings
      .createQueryBuilder('h')
      .select('MAX(h.as_of)', 'as_of')
      .where('h.user_id = :userId', { userId })
      .getRawOne<{ as_of: string | null }>();
    return row?.as_of ?? null;
  }
}
