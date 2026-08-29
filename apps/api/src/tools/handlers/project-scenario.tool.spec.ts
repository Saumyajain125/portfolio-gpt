import type { ProjectScenarioInput } from 'shared';
import { ProjectScenarioTool } from './project-scenario.tool';
import type { ToolContext } from '../tool.types';

const ctx: ToolContext = { userId: 'u-1', conversationId: 'c-1', traceId: 't-1' };
const AS_OF = '2024-03-31';

const TXNS = [{ txn_date: '2023-04-01', amount: '-60000' }];

function buildTool(
  opts: { txns?: unknown[]; value?: string | null; codes?: string[]; asOf?: string | null } = {},
) {
  const sql: string[] = [];
  const db = {
    query: async (text: string) => {
      sql.push(text);
      if (text.includes('DISTINCT scheme_code') || text.includes('FROM schemes WHERE category')) {
        return (opts.codes ?? ['118955']).map((scheme_code) => ({ scheme_code }));
      }
      if (text.includes('MAX(as_of) AS as_of')) {
        return [{ as_of: opts.asOf === undefined ? AS_OF : opts.asOf }];
      }
      if (text.includes('AS value FROM holdings')) {
        return [{ value: opts.value === undefined ? '80123.40' : opts.value }];
      }
      return opts.txns ?? TXNS;
    },
  };
  return { tool: new ProjectScenarioTool(db as never), sql };
}

const base: ProjectScenarioInput = { basis: 'portfolio', years: 10 };

describe('ProjectScenarioTool', () => {
  it('uses a supplied rate and reports it as the user\'s assumption', async () => {
    const { tool } = buildTool({ value: '208323.40' });
    const out = await tool.handler({ ...base, annual_return_pct: 12 }, ctx);

    expect(out.assumption).toMatchObject({
      annual_return_pct: 12,
      source: 'user_supplied',
      years: 10,
    });
    expect(out.starting_value).toBe(208323.4);
    expect(out.scenarios[0].final_value).toBe(647020.86);
  });

  it('falls back to the position\'s own historical XIRR when no rate is given', async () => {
    const { tool } = buildTool();
    const out = await tool.handler(base, ctx);

    expect(out.assumption.source).toBe('historical_xirr');
    expect(out.assumption.historical_xirr_pct).not.toBeNull();
    expect(out.assumption.annual_return_pct).toBe(out.assumption.historical_xirr_pct);
  });

  it('returns no scenarios and tells the model to ask when no rate can be resolved', async () => {
    // The AD-3 guard: with no supplied rate and no ledger history there is no
    // honest assumption, so the tool must not manufacture one for the model.
    const { tool } = buildTool({ txns: [], value: null });
    const out = await tool.handler(base, ctx);

    expect(out.scenarios).toEqual([]);
    expect(out.assumption.annual_return_pct).toBeNull();
    expect(out.assumption.source).toBe('unavailable');
    expect(out.note).toMatch(/ask the user/i);
    expect(out.note).toMatch(/do not choose a rate yourself/i);
  });

  it('runs a what-if band around the base assumption, base first', async () => {
    const { tool } = buildTool({ value: '100000' });
    const out = await tool.handler({ ...base, annual_return_pct: 12, years: 1 }, ctx);

    expect(out.scenarios.map((s) => s.annual_return_pct)).toEqual([12, 7, 17]);
    expect(out.scenarios[0].label).toBe('assumed 12% p.a.');
    expect(out.scenarios[0].final_value).toBe(112000);
    expect(out.scenarios[1].final_value).toBe(107000);
  });

  it('separates contributions from growth', async () => {
    const { tool } = buildTool({ value: '100000' });
    const out = await tool.handler(
      { ...base, annual_return_pct: 0, years: 2, monthly_contribution: 1000 },
      ctx,
    );

    expect(out.total_contributed).toBe(24000);
    expect(out.scenarios[0].final_value).toBe(124000);
    expect(out.scenarios[0].total_growth).toBe(0);
  });

  it('rejects a scheme basis with no scheme_code', async () => {
    const { tool } = buildTool();
    const out = await tool.handler({ basis: 'scheme', years: 5 }, ctx);

    expect(out.scenarios).toEqual([]);
    expect(out.note).toMatch(/requires a scheme_code/i);
  });

  it('always carries the projection disclaimer', async () => {
    const { tool } = buildTool();
    const out = await tool.handler({ ...base, annual_return_pct: 10 }, ctx);

    expect(out.disclaimer).toMatch(/not a forecast/i);
  });

  it('scopes every query to the session user (FR-13)', async () => {
    const { sql, tool } = buildTool();
    await tool.handler({ ...base, annual_return_pct: 10 }, ctx);

    const userScoped = sql.filter((s) => /FROM (holdings|transactions)/.test(s));
    expect(userScoped.length).toBeGreaterThan(0);
    expect(userScoped.every((s) => s.includes('user_id = $1'))).toBe(true);
  });
});
