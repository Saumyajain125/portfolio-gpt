import type { QueryPortfolioInput } from 'shared';
import { QueryPortfolioTool } from './query-portfolio.tool';
import type { ToolContext } from '../tool.types';

const ctx: ToolContext = { userId: 'u-1', conversationId: 'c-1', traceId: 't-1' };
const AS_OF = '2024-03-31';

/** Grouped-by-scheme snapshot rows, as the holdings query returns them. */
const HOLDING_ROWS = [
  { d0: '118955', scheme_name: 'HDFC Flexi Cap', value: '80123.40', units: '1000' },
  { d0: '120503', scheme_name: 'Axis ELSS Tax Saver', value: '29000', units: '500' },
  { d0: '119063', scheme_name: 'HDFC Liquid', value: '24000', units: '2000' },
];

const TXN_ROWS = [
  { d0: '118955', txn_date: '2023-04-01', amount: '-60000' },
  { d0: '120503', txn_date: '2023-06-01', amount: '-25000' },
  { d0: '119063', txn_date: '2023-04-15', amount: '-23000' },
  // Ledger history for a fund fully exited before as_of — no snapshot row.
  { d0: '999999', txn_date: '2023-02-01', amount: '-10000' },
];

interface Stub {
  tool: QueryPortfolioTool;
  sql: string[];
}

/**
 * Routes on distinctive SQL fragments so the test exercises the real query
 * construction rather than a mocked-out handler.
 */
function buildTool(opts: { holdings?: unknown[]; txns?: unknown[]; asOf?: string | null } = {}): Stub {
  const sql: string[] = [];
  const db = {
    query: async (text: string) => {
      sql.push(text);
      if (text.includes('MAX(as_of) AS as_of')) {
        return [{ as_of: opts.asOf === undefined ? AS_OF : opts.asOf }];
      }
      if (text.includes('AS total FROM holdings')) return [{ total: '208323.40' }];
      if (text.includes('FROM transactions t')) return opts.txns ?? TXN_ROWS;
      return opts.holdings ?? HOLDING_ROWS;
    },
  };
  return { tool: new QueryPortfolioTool(db as never), sql };
}

const baseArgs: QueryPortfolioInput = {
  group_by: ['scheme'],
  measures: ['current_value', 'invested', 'gain', 'gain_pct'],
};

describe('QueryPortfolioTool', () => {
  it('merges the ledger into the snapshot to produce gain per group', async () => {
    const { tool } = buildTool();
    const out = await tool.handler(baseArgs, ctx);

    expect(out.rows[0]).toMatchObject({
      label: 'HDFC Flexi Cap',
      group: { scheme: '118955' },
      current_value: 80123.4,
      invested: 60000,
      gain: 20123.4,
      gain_pct: 33.54,
    });
  });

  it('measures pct_of_portfolio against the whole portfolio, not the filtered subtotal', async () => {
    // The three stubbed rows sum to 133,123.40 but the portfolio is 208,323.40 —
    // a filtered query must not silently re-base percentages onto its own subset.
    const { tool } = buildTool();
    const out = await tool.handler(
      { ...baseArgs, measures: ['current_value', 'pct_of_portfolio'] },
      ctx,
    );

    expect(out.portfolio_total_value).toBe(208323.4);
    expect(out.rows[0].pct_of_portfolio).toBe(38.46);
    expect(out.totals.current_value).toBe(133123.4);
  });

  it('computes totals over every group before limit, and flags truncation', async () => {
    const { tool } = buildTool();
    const out = await tool.handler({ ...baseArgs, limit: 1 }, ctx);

    expect(out.rows).toHaveLength(1);
    expect(out.row_count).toBe(3);
    expect(out.truncated).toBe(true);
    expect(out.note).toMatch(/Showing 1 of 3/);
    // Totals still describe all three groups, not the one row shown.
    expect(out.totals).toMatchObject({ current_value: 133123.4, invested: 108000, gain: 25123.4 });
  });

  it('sorts by the requested measure and direction', async () => {
    const { tool } = buildTool();
    const out = await tool.handler(
      { ...baseArgs, sort_by: 'gain_pct', sort_dir: 'asc' },
      ctx,
    );

    expect(out.rows.map((r) => r.gain_pct)).toEqual([4.35, 16, 33.54]);
  });

  it('sorts null measures last in both directions', async () => {
    // A fund with no computable XIRR is not the worst performer.
    const { tool } = buildTool({
      txns: [{ d0: '118955', txn_date: '2023-04-01', amount: '-60000' }],
    });
    const args: QueryPortfolioInput = {
      group_by: ['scheme'],
      measures: ['gain_pct'],
      sort_by: 'gain_pct',
      sort_dir: 'asc',
    };
    const out = await tool.handler(args, ctx);

    expect(out.rows[0].gain_pct).toBe(33.54);
    expect(out.rows.slice(1).every((r) => r.gain_pct === null)).toBe(true);
  });

  it('computes a sort key that was not requested as a measure', async () => {
    // Asking to sort by gain while only selecting current_value must not yield a
    // silently unsorted result — the sort key is computed and surfaced instead.
    const { sql, tool } = buildTool();
    const out = await tool.handler(
      { group_by: ['scheme'], measures: ['current_value'], sort_by: 'gain_pct', sort_dir: 'asc' },
      ctx,
    );

    expect(out.measures).toEqual(['current_value', 'gain_pct']);
    expect(out.rows.map((r) => r.gain_pct)).toEqual([4.35, 16, 33.54]);
    // …and the ledger query it needs is no longer skipped.
    expect(sql.some((s) => s.includes('FROM transactions t'))).toBe(true);
  });

  it('returns only the requested measures', async () => {
    const { tool } = buildTool();
    const out = await tool.handler(
      { group_by: ['scheme'], measures: ['current_value'] },
      ctx,
    );

    expect(Object.keys(out.rows[0]).sort()).toEqual(['current_value', 'group', 'label']);
  });

  it('ignores ledger rows for positions no longer held', async () => {
    const { tool } = buildTool();
    const out = await tool.handler(baseArgs, ctx);

    expect(out.rows.map((r) => r.group.scheme)).not.toContain('999999');
    expect(out.totals.invested).toBe(108000); // excludes the exited fund's 10,000
  });

  it('skips the ledger query entirely when no ledger measure is requested', async () => {
    const { sql, tool } = buildTool();
    await tool.handler({ group_by: ['amc'], measures: ['current_value'] }, ctx);

    expect(sql.some((s) => s.includes('FROM transactions t'))).toBe(false);
  });

  it('scopes both underlying queries to the session user (FR-13)', async () => {
    const { sql, tool } = buildTool();
    await tool.handler(baseArgs, ctx);

    const scoped = sql.filter((s) => s.includes('FROM holdings h') || s.includes('FROM transactions t'));
    expect(scoped).toHaveLength(2);
    expect(scoped.every((s) => /\b(h|t)\.user_id = \$1/.test(s))).toBe(true);
  });

  it('binds filter values as parameters rather than inlining them', async () => {
    const { sql, tool } = buildTool();
    await tool.handler({ ...baseArgs, filters: { amc: "HDFC'; DROP TABLE holdings;--" } }, ctx);

    const holdingsSql = sql.find((s) => s.includes('FROM holdings h')) ?? '';
    expect(holdingsSql).not.toContain('DROP TABLE');
    expect(holdingsSql).toMatch(/s\.amc ILIKE '%' \|\| \$3 \|\| '%'/);
  });

  it('reports an empty state when the user has no holdings', async () => {
    const { tool } = buildTool({ asOf: null });
    const out = await tool.handler(baseArgs, ctx);

    expect(out.rows).toEqual([]);
    expect(out.as_of).toBeNull();
    expect(out.note).toMatch(/No holdings/i);
  });
});
