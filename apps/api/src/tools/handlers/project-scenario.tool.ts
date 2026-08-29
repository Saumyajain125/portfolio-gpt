import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  projectScenarioInput,
  type ProjectScenarioInput,
  type ProjectScenarioResult,
  type ProjectionScenario,
} from 'shared';
import { num, round2 } from '../math/money';
import { projectSchedule, scenarioLabel, scenarioRates } from '../math/projection';
import { xirr, type Cashflow } from '../math/xirr';
import type { ToolContext, ToolDefinition } from '../tool.types';

const DISCLAIMER =
  'Projection only. This compounds a stated assumption forward — it is not a ' +
  'forecast, and actual returns will differ. Past returns do not predict future ' +
  'returns.';

/**
 * TOOL-8 — forward projection of a current position under an explicit rate.
 *
 * The design point is that the assumption is always visible and always someone's
 * choice: the user's rate if given, otherwise the position's own historical
 * XIRR, and otherwise nothing at all. When neither exists this returns zero
 * scenarios and a note telling the model to ask — the one thing it must never do
 * is pick a plausible-sounding rate and present the output as a projection
 * (AD-3: the model supplies no numbers, including assumptions it invented).
 */
@Injectable()
export class ProjectScenarioTool
  implements ToolDefinition<ProjectScenarioInput, ProjectScenarioResult>
{
  readonly name = 'project_scenario' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = projectScenarioInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    args: ProjectScenarioInput,
    ctx: ToolContext,
  ): Promise<ProjectScenarioResult> => {
    const codes = await this.scopeCodes(args, ctx.userId);
    const label = this.scopeLabel(args);
    const monthly = args.monthly_contribution ?? 0;

    if (codes === null) {
      return this.empty(args, label, null, 0, monthly, {
        source: 'unavailable',
        note: 'Scope requires a scheme_code (scheme) or category (category).',
      });
    }

    const asOf = args.as_of ?? (await this.latestAsOf(ctx.userId));
    const startingValue = asOf ? await this.valueAt(ctx.userId, codes, asOf) : 0;
    const historical = await this.historicalXirr(ctx.userId, codes, asOf, startingValue);

    // Resolve the rate: the user's, else the position's own history, else stop.
    const rate = args.annual_return_pct ?? historical;
    if (rate === null) {
      return this.empty(args, label, asOf, startingValue, monthly, {
        source: 'unavailable',
        historical,
        note:
          'No return assumption available: none was supplied and this position ' +
          'has no computable historical XIRR. Ask the user what annual return to ' +
          'assume, then call again with annual_return_pct. Do not choose a rate ' +
          'yourself.',
      });
    }

    const baseRate = round2(rate);
    const rates = scenarioRates(baseRate, args.scenario_return_pcts);
    const scenarios: ProjectionScenario[] = rates.map((r) => {
      const schedule = projectSchedule(startingValue, r, args.years, monthly);
      const final = schedule[schedule.length - 1];
      return {
        label: scenarioLabel(r, baseRate),
        annual_return_pct: r,
        final_value: final.projected_value,
        total_growth: round2(
          final.projected_value - startingValue - final.contributed,
        ),
        schedule,
      };
    });

    return {
      basis: args.basis,
      label,
      as_of: asOf,
      starting_value: round2(startingValue),
      assumption: {
        annual_return_pct: baseRate,
        source: args.annual_return_pct != null ? 'user_supplied' : 'historical_xirr',
        historical_xirr_pct: historical,
        monthly_contribution: round2(monthly),
        years: args.years,
      },
      total_contributed: round2(monthly * 12 * args.years),
      scenarios,
      disclaimer: DISCLAIMER,
      note:
        startingValue === 0 && monthly === 0
          ? 'Starting value is 0 and no monthly contribution was given — the ' +
            'projection is flat. Check the scope or add a contribution.'
          : undefined,
    };
  };

  /** Historical XIRR for the scope, used as the default assumption. */
  private async historicalXirr(
    userId: string,
    codes: string[],
    asOf: string | null,
    startingValue: number,
  ): Promise<number | null> {
    if (codes.length === 0) return null;
    const rows: { txn_date: string; amount: string }[] = await this.db.query(
      `SELECT txn_date, amount FROM transactions
        WHERE user_id = $1 AND amount <> 0 AND scheme_code = ANY($2::text[])
          AND ($3::date IS NULL OR txn_date <= $3)
        ORDER BY txn_date ASC`,
      [userId, codes, asOf],
    );
    const flows: Cashflow[] = rows.map((r) => ({
      date: r.txn_date,
      amount: num(r.amount),
    }));
    if (asOf && startingValue > 0) flows.push({ date: asOf, amount: startingValue });
    return xirr(flows);
  }

  private async valueAt(
    userId: string,
    codes: string[],
    asOf: string,
  ): Promise<number> {
    if (codes.length === 0) return 0;
    const [row]: { value: string | null }[] = await this.db.query(
      `SELECT SUM(current_value) AS value FROM holdings
        WHERE user_id = $1 AND as_of = $2 AND scheme_code = ANY($3::text[])`,
      [userId, asOf, codes],
    );
    return num(row?.value);
  }

  /** Mirrors calculate_xirr's scoping: userId always from the session (FR-13). */
  private async scopeCodes(
    args: ProjectScenarioInput,
    userId: string,
  ): Promise<string[] | null> {
    if (args.basis === 'scheme') {
      return args.scheme_code ? [args.scheme_code] : null;
    }
    if (args.basis === 'category') {
      if (!args.category) return null;
      const rows: { scheme_code: string }[] = await this.db.query(
        'SELECT scheme_code FROM schemes WHERE category = $1',
        [args.category],
      );
      return rows.map((r) => r.scheme_code);
    }
    const rows: { scheme_code: string }[] = await this.db.query(
      'SELECT DISTINCT scheme_code FROM holdings WHERE user_id = $1',
      [userId],
    );
    return rows.map((r) => r.scheme_code);
  }

  private scopeLabel(args: ProjectScenarioInput): string {
    if (args.basis === 'scheme') return args.scheme_code ?? 'scheme';
    if (args.basis === 'category') return args.category ?? 'category';
    return 'whole portfolio';
  }

  private empty(
    args: ProjectScenarioInput,
    label: string,
    asOf: string | null,
    startingValue: number,
    monthly: number,
    opts: {
      source: ProjectScenarioResult['assumption']['source'];
      historical?: number | null;
      note: string;
    },
  ): ProjectScenarioResult {
    return {
      basis: args.basis,
      label,
      as_of: asOf,
      starting_value: round2(startingValue),
      assumption: {
        annual_return_pct: null,
        source: opts.source,
        historical_xirr_pct: opts.historical ?? null,
        monthly_contribution: round2(monthly),
        years: args.years,
      },
      total_contributed: round2(monthly * 12 * args.years),
      scenarios: [],
      disclaimer: DISCLAIMER,
      note: opts.note,
    };
  }

  private async latestAsOf(userId: string): Promise<string | null> {
    const [row]: { as_of: string | null }[] = await this.db.query(
      'SELECT MAX(as_of) AS as_of FROM holdings WHERE user_id = $1',
      [userId],
    );
    return row?.as_of ?? null;
  }
}
