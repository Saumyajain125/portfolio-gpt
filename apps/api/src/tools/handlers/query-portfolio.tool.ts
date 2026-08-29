import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  queryPortfolioInput,
  type QueryDimension,
  type QueryMeasure,
  type QueryPortfolioInput,
  type QueryPortfolioResult,
  type QueryPortfolioRow,
} from 'shared';
import { num, round2, round4 } from '../math/money';
import { xirr, type Cashflow } from '../math/xirr';
import type { ToolContext, ToolDefinition } from '../tool.types';

/**
 * Whitelisted SQL for each dimension. The model supplies a Zod enum member, not
 * a column — this map is the only place a dimension becomes SQL, so a composable
 * query surface never becomes a composable SQL surface (FR-13, GUARDRAILS L2).
 */
const DIM_SQL: Record<QueryDimension, string> = {
  scheme: 's.scheme_code',
  category: 's.category',
  sub_category: "COALESCE(s.sub_category, 'n/a')",
  amc: 's.amc',
  market_cap: "COALESCE(s.market_cap, 'n/a')",
  folio: 'f.folio_no',
};

/** Filter name → SQL predicate. Values are always bound, never interpolated. */
const FILTER_SQL: Record<string, (p: string) => string> = {
  category: (p) => `s.category = ${p}`,
  sub_category: (p) => `s.sub_category = ${p}`,
  amc: (p) => `s.amc ILIKE '%' || ${p} || '%'`,
  market_cap: (p) => `s.market_cap = ${p}`,
  scheme_code: (p) => `s.scheme_code = ${p}`,
  folio_no: (p) => `f.folio_no = ${p}`,
};

/** Measures that need the transaction ledger, not just the holdings snapshot. */
const LEDGER_MEASURES: QueryMeasure[] = ['invested', 'gain', 'gain_pct', 'xirr_pct'];

interface GroupAgg {
  key: string;
  group: Partial<Record<QueryDimension, string>>;
  label: string;
  value: number;
  units: number;
  invested: number;
  flows: Cashflow[];
}

/**
 * TOOL-7 — the composable slice. The model chooses dimensions, measures, filters
 * and ordering; TypeScript does every sum, ratio and rounding (AD-3) and the
 * user predicate is bound from the session on both underlying queries (FR-13).
 *
 * Rows are anchored on current holdings, so a fully redeemed fund does not
 * appear even when it has ledger history — pct_of_portfolio would otherwise be a
 * 0% row in a total that no longer includes it. get_transactions covers those.
 */
@Injectable()
export class QueryPortfolioTool
  implements ToolDefinition<QueryPortfolioInput, QueryPortfolioResult>
{
  readonly name = 'query_portfolio' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = queryPortfolioInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    args: QueryPortfolioInput,
    ctx: ToolContext,
  ): Promise<QueryPortfolioResult> => {
    // Sorting by a measure that wasn't requested would otherwise leave every row
    // holding `undefined` for the sort key — a silently unsorted result, which is
    // worse than either erroring or obliging. Compute and return it instead.
    const measures = this.effectiveMeasures(args);

    const asOf = args.as_of ?? (await this.latestAsOf(ctx.userId));
    if (!asOf) {
      return {
        as_of: null,
        group_by: args.group_by,
        measures,
        rows: [],
        totals: { current_value: 0, invested: 0, gain: 0, gain_pct: null },
        portfolio_total_value: 0,
        row_count: 0,
        truncated: false,
        note: 'No holdings on file for this user.',
      };
    }

    const groups = await this.aggregate(args, measures, ctx.userId, asOf);
    const portfolioTotal = await this.portfolioTotal(ctx.userId, asOf);

    // Totals are over every matching group, computed before `limit` — a "top 5"
    // query still reports the true denominator rather than the visible subtotal.
    const totalValue = groups.reduce((s, g) => s + g.value, 0);
    const totalInvested = groups.reduce((s, g) => s + g.invested, 0);
    const totalGain = totalValue - totalInvested;

    const rows = this.project(groups, measures, portfolioTotal);
    const sorted = this.sort(rows, args, measures);
    const limit = args.limit ?? sorted.length;
    const truncated = sorted.length > limit;

    return {
      as_of: asOf,
      group_by: args.group_by,
      measures,
      rows: sorted.slice(0, limit),
      totals: {
        current_value: round2(totalValue),
        invested: round2(totalInvested),
        gain: round2(totalGain),
        gain_pct: totalInvested > 0 ? round2((totalGain / totalInvested) * 100) : null,
      },
      portfolio_total_value: round2(portfolioTotal),
      row_count: sorted.length,
      truncated,
      note: truncated
        ? `Showing ${limit} of ${sorted.length} groups; totals cover all ${sorted.length}.`
        : undefined,
    };
  };

  /** Requested measures plus the sort key, so the sort always has a value to use. */
  private effectiveMeasures(args: QueryPortfolioInput): QueryMeasure[] {
    if (!args.sort_by || args.measures.includes(args.sort_by)) return args.measures;
    return [...args.measures, args.sort_by];
  }

  /** Holdings snapshot + (when needed) ledger, merged into one group per key. */
  private async aggregate(
    args: QueryPortfolioInput,
    measures: QueryMeasure[],
    userId: string,
    asOf: string,
  ): Promise<GroupAgg[]> {
    const dims = args.group_by;
    const dimSelect = dims
      .map((d, i) => `${DIM_SQL[d]} AS d${i}`)
      .join(', ');
    const dimGroup = dims.map((d) => DIM_SQL[d]).join(', ');

    // $1 userId, $2 asOf, then one param per filter.
    const params: unknown[] = [userId, asOf];
    const where = this.filterClauses(args.filters, params);

    const holdingRows: Record<string, string>[] = await this.db.query(
      `SELECT ${dimSelect},
              MAX(s.name) AS scheme_name,
              SUM(h.current_value) AS value,
              SUM(h.units) AS units
         FROM holdings h
         JOIN schemes s ON s.scheme_code = h.scheme_code
         JOIN folios  f ON f.id = h.folio_id
        WHERE h.user_id = $1 AND h.as_of = $2${where}
        GROUP BY ${dimGroup}`,
      params,
    );

    const groups = new Map<string, GroupAgg>();
    for (const row of holdingRows) {
      const group = this.groupOf(dims, row);
      const key = this.keyOf(dims, row);
      groups.set(key, {
        key,
        group,
        label: this.labelOf(dims, row),
        value: num(row.value),
        units: num(row.units),
        invested: 0,
        flows: [],
      });
    }

    if (!measures.some((m) => LEDGER_MEASURES.includes(m))) return [...groups.values()];

    // Ledger, bucketed by the same dimension expressions. Bound to the same
    // userId and truncated at as_of so invested and value describe one moment.
    const txnParams: unknown[] = [userId, asOf];
    const txnWhere = this.filterClauses(args.filters, txnParams);
    const txnRows: Record<string, string>[] = await this.db.query(
      `SELECT ${dimSelect}, t.txn_date AS txn_date, t.amount AS amount
         FROM transactions t
         JOIN schemes s ON s.scheme_code = t.scheme_code
         JOIN folios  f ON f.id = t.folio_id
        WHERE t.user_id = $1 AND t.txn_date <= $2 AND t.amount <> 0${txnWhere}
        ORDER BY t.txn_date ASC`,
      txnParams,
    );

    for (const row of txnRows) {
      const group = groups.get(this.keyOf(dims, row));
      if (!group) continue; // ledger history for a position no longer held
      const amount = num(row.amount);
      if (amount < 0) group.invested += -amount;
      group.flows.push({ date: row.txn_date, amount });
    }

    // Terminal inflow so each group's XIRR closes at its own current value.
    for (const group of groups.values()) {
      if (group.value > 0) group.flows.push({ date: asOf, amount: group.value });
    }

    return [...groups.values()];
  }

  /** Build `AND ...` predicates for the supplied filters, pushing bound values. */
  private filterClauses(
    filters: QueryPortfolioInput['filters'],
    params: unknown[],
  ): string {
    if (!filters) return '';
    const clauses: string[] = [];
    for (const [name, value] of Object.entries(filters)) {
      const build = FILTER_SQL[name];
      if (!build || value === undefined) continue;
      params.push(value);
      clauses.push(build(`$${params.length}`));
    }
    return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
  }

  /** Only the requested measures are returned — the model gets what it asked for. */
  private project(
    groups: GroupAgg[],
    measures: QueryMeasure[],
    portfolioTotal: number,
  ): QueryPortfolioRow[] {
    const wants = (m: QueryMeasure) => measures.includes(m);

    return groups.map((g) => {
      const gain = g.value - g.invested;
      const row: QueryPortfolioRow = { label: g.label, group: g.group };

      if (wants('current_value')) row.current_value = round2(g.value);
      if (wants('units')) row.units = round4(g.units);
      if (wants('invested')) row.invested = round2(g.invested);
      if (wants('gain')) row.gain = round2(gain);
      if (wants('gain_pct')) {
        row.gain_pct = g.invested > 0 ? round2((gain / g.invested) * 100) : null;
      }
      if (wants('pct_of_portfolio')) {
        row.pct_of_portfolio =
          portfolioTotal > 0 ? round2((g.value / portfolioTotal) * 100) : 0;
      }
      if (wants('xirr_pct')) row.xirr_pct = xirr(g.flows);

      return row;
    });
  }

  /**
   * Ranking is the model's most common reason to do arithmetic on tool output,
   * so it is done here. Nulls always sort last regardless of direction — a fund
   * with no computable XIRR is not the "worst performer".
   */
  private sort(
    rows: QueryPortfolioRow[],
    args: QueryPortfolioInput,
    measures: QueryMeasure[],
  ): QueryPortfolioRow[] {
    const by =
      args.sort_by ?? (measures.includes('current_value') ? 'current_value' : measures[0]);
    const dir = args.sort_dir ?? 'desc';
    const sign = dir === 'asc' ? 1 : -1;

    return [...rows].sort((a, b) => {
      const av = a[by] as number | null | undefined;
      const bv = b[by] as number | null | undefined;
      if (av == null && bv == null) return a.label.localeCompare(b.label);
      if (av == null) return 1;
      if (bv == null) return -1;
      return av === bv ? a.label.localeCompare(b.label) : sign * (av - bv);
    });
  }

  private groupOf(
    dims: QueryDimension[],
    row: Record<string, string>,
  ): Partial<Record<QueryDimension, string>> {
    const group: Partial<Record<QueryDimension, string>> = {};
    dims.forEach((d, i) => {
      group[d] = row[`d${i}`];
    });
    return group;
  }

  private keyOf(dims: QueryDimension[], row: Record<string, string>): string {
    return dims.map((_, i) => row[`d${i}`]).join('\u0000');
  }

  /** Scheme groups read as codes; show the fund name the user would recognise. */
  private labelOf(dims: QueryDimension[], row: Record<string, string>): string {
    return dims
      .map((d, i) => (d === 'scheme' ? row.scheme_name ?? row[`d${i}`] : row[`d${i}`]))
      .join(' · ');
  }

  private async portfolioTotal(userId: string, asOf: string): Promise<number> {
    const [row]: { total: string | null }[] = await this.db.query(
      `SELECT SUM(current_value) AS total FROM holdings
        WHERE user_id = $1 AND as_of = $2`,
      [userId, asOf],
    );
    return num(row?.total);
  }

  private async latestAsOf(userId: string): Promise<string | null> {
    const [row]: { as_of: string | null }[] = await this.db.query(
      'SELECT MAX(as_of) AS as_of FROM holdings WHERE user_id = $1',
      [userId],
    );
    return row?.as_of ?? null;
  }
}
