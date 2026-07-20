import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Holding } from '../database/entities';
import { num, round2 } from '../tools/math/money';

export interface PortfolioSummary {
  totalValue: number;
  schemeCount: number;
  asOf: string | null;
}

/** Non-agentic dashboard summary (GET /api/portfolio/summary). User-scoped. */
@Injectable()
export class PortfolioService {
  constructor(
    @InjectRepository(Holding) private readonly holdings: Repository<Holding>,
  ) {}

  async summary(userId: string): Promise<PortfolioSummary> {
    const row = await this.holdings
      .createQueryBuilder('h')
      .select('MAX(h.as_of)', 'as_of')
      .addSelect(
        'COALESCE(SUM(h.current_value) FILTER (WHERE h.as_of = (SELECT MAX(as_of) FROM holdings WHERE user_id = :userId)), 0)',
        'total',
      )
      .addSelect(
        'COUNT(DISTINCT h.scheme_code) FILTER (WHERE h.as_of = (SELECT MAX(as_of) FROM holdings WHERE user_id = :userId))',
        'schemes',
      )
      .where('h.user_id = :userId', { userId })
      .getRawOne<{ as_of: string | null; total: string; schemes: string }>();

    return {
      totalValue: round2(num(row?.total)),
      schemeCount: Number(row?.schemes ?? 0),
      asOf: row?.as_of ?? null,
    };
  }
}
