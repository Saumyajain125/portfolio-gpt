import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Holding } from '../database/entities';
import { DEMO_S3_KEY } from '../demo/demo.service';
import { num, round2, round4 } from '../tools/math/money';

export interface PortfolioSummary {
  totalValue: number;
  schemeCount: number;
  asOf: string | null;
}

/** One position in the sidebar list. Folio numbers are deliberately not exposed. */
export interface PortfolioHolding {
  schemeCode: string;
  name: string;
  amc: string;
  category: string | null;
  units: number;
  nav: number;
  currentValue: number;
}

export interface PortfolioHoldings {
  asOf: string | null;
  totalValue: number;
  holdings: PortfolioHolding[];
  /**
   * These positions came from the demo seed, not an uploaded statement. The UI
   * had no way to tell the two apart, so a seeded demo portfolio was
   * indistinguishable from a real one — and an upload that imported nothing
   * looked like it had imported nine holdings.
   */
  isDemo: boolean;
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

  /**
   * Positions at the latest statement date, one row per scheme (units summed
   * across folios), largest first — what the sidebar renders. User-scoped.
   */
  async holdingsList(userId: string): Promise<PortfolioHoldings> {
    const asOf = await this.latestAsOf(userId);
    if (!asOf) return { asOf: null, totalValue: 0, holdings: [], isDemo: false };

    const rows = await this.holdings
      .createQueryBuilder('h')
      .innerJoin('schemes', 's', 's.scheme_code = h.scheme_code')
      .innerJoin('folios', 'f', 'f.id = h.folio_id')
      .innerJoin('documents', 'd', 'd.id = f.document_id')
      .select([
        'h.scheme_code AS scheme_code',
        's.name AS name',
        's.amc AS amc',
        's.category AS category',
        'SUM(h.units) AS units',
        'MAX(h.nav) AS nav',
        'SUM(h.current_value) AS current_value',
        `BOOL_OR(d.s3_key = '${DEMO_S3_KEY}') AS is_demo`,
      ])
      .where('h.user_id = :userId', { userId }) // FR-13 scoping
      .andWhere('h.as_of = :asOf', { asOf })
      .groupBy('h.scheme_code')
      .addGroupBy('s.name')
      .addGroupBy('s.amc')
      .addGroupBy('s.category')
      .orderBy('SUM(h.current_value)', 'DESC')
      .getRawMany();

    const holdings = rows.map((r) => ({
      schemeCode: r.scheme_code,
      name: r.name,
      amc: r.amc,
      category: r.category ?? null,
      units: round4(num(r.units)),
      nav: round4(num(r.nav)),
      currentValue: round2(num(r.current_value)),
    }));

    return {
      asOf,
      totalValue: round2(holdings.reduce((s, h) => s + h.currentValue, 0)),
      holdings,
      isDemo: rows.some((r) => r.is_demo === true),
    };
  }

  private async latestAsOf(userId: string): Promise<string | null> {
    const row = await this.holdings
      .createQueryBuilder('h')
      .select('MAX(h.as_of)', 'as_of')
      .where('h.user_id = :userId', { userId })
      .getRawOne<{ as_of: string | null }>();
    return row?.as_of ?? null;
  }
}
