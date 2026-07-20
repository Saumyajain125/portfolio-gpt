import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  getAssetAllocationInput,
  type GetAssetAllocationInput,
  type GetAssetAllocationResult,
} from 'shared';
import { Holding } from '../../database/entities';
import { num, round2 } from '../math/money';
import type { ToolContext, ToolDefinition } from '../tool.types';

const GROUP_COLUMN: Record<GetAssetAllocationInput['group_by'], string> = {
  category: 's.category',
  amc: 's.amc',
  market_cap: "COALESCE(s.market_cap, 'n/a')",
};

/** TOOL-4 — portfolio broken into buckets; percentages computed server-side. */
@Injectable()
export class GetAssetAllocationTool
  implements ToolDefinition<GetAssetAllocationInput, GetAssetAllocationResult>
{
  readonly name = 'get_asset_allocation' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = getAssetAllocationInput;

  constructor(
    @InjectRepository(Holding) private readonly holdings: Repository<Holding>,
  ) {}

  handler = async (
    args: GetAssetAllocationInput,
    ctx: ToolContext,
  ): Promise<GetAssetAllocationResult> => {
    const asOf = args.as_of ?? (await this.latestAsOf(ctx.userId));
    if (!asOf) return { as_of: null, total_value: 0, buckets: [] };

    const col = GROUP_COLUMN[args.group_by];
    const rows = await this.holdings
      .createQueryBuilder('h')
      .innerJoin('schemes', 's', 's.scheme_code = h.scheme_code')
      .select(`${col}`, 'label')
      .addSelect('SUM(h.current_value)', 'value')
      .where('h.user_id = :userId', { userId: ctx.userId }) // FR-13 scoping
      .andWhere('h.as_of = :asOf', { asOf })
      .groupBy(col)
      .getRawMany<{ label: string; value: string }>();

    const total = rows.reduce((s, r) => s + num(r.value), 0);
    const buckets = rows
      .map((r) => ({
        label: r.label,
        value: round2(num(r.value)),
        pct: total > 0 ? round2((num(r.value) / total) * 100) : 0,
      }))
      .sort((a, b) => b.value - a.value);

    return { as_of: asOf, total_value: round2(total), buckets };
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
