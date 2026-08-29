import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  planGoalsInput,
  type GoalPlanRow,
  type PlanGoalsInput,
  type PlanGoalsResult,
  type ProfileGoal,
} from 'shared';
import {
  inflate,
  planGoal,
  retirementCorpus,
} from '../../planning/planning';
import { missingFields, readProfile } from '../../planning/profile.repository';
import { num, round2 } from '../math/money';
import { xirr, type Cashflow } from '../math/xirr';
import type { ToolContext, ToolDefinition } from '../tool.types';

const DEFAULT_INFLATION = 6;
const DEFAULT_YEARS_IN_RETIREMENT = 25;
/** Only used when the user gives no rate and the ledger cannot supply one. */
const FALLBACK_RETURN = 12;

/**
 * TOOL-11 — where each goal stands.
 *
 * Every figure is TypeScript arithmetic on a stated assumption (AD-3): the
 * assumed return and inflation are returned so the answer can name them, and
 * none of it claims to know what markets will do. Present-day costs are inflated
 * to the target date, and retirement is sized on an inflation-adjusted
 * withdrawal — a nominal-return annuity is how a retirement number comes out far
 * too small.
 *
 * The existing portfolio is split across goals pro-rata by target, and the
 * result says so. Nothing in the data earmarks a fund to a goal, so any split is
 * a stated convention; attributing the whole corpus to every goal would count
 * the same rupees several times over and report every goal as on track.
 */
@Injectable()
export class PlanGoalsTool
  implements ToolDefinition<PlanGoalsInput, PlanGoalsResult>
{
  readonly name = 'plan_goals' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = planGoalsInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    args: PlanGoalsInput,
    ctx: ToolContext,
  ): Promise<PlanGoalsResult> => {
    const { profile, goals } = await readProfile(this.db, ctx.userId);
    const missing = missingFields(profile, goals);

    const [row]: { total: string | null; as_of: string | null }[] =
      await this.db.query(
        `SELECT SUM(current_value) AS total, MAX(as_of) AS as_of
           FROM holdings
          WHERE user_id = $1
            AND as_of = (SELECT MAX(as_of) FROM holdings WHERE user_id = $1)`,
        [ctx.userId],
      );
    const portfolioValue = round2(num(row?.total));
    const asOf = row?.as_of ?? null;

    const inflation = args.inflation_pct ?? DEFAULT_INFLATION;
    const assumption = await this.resolveReturn(ctx.userId, args, asOf, portfolioValue);

    const selected = args.goal_name
      ? goals.filter((g) => g.name.toLowerCase() === args.goal_name!.toLowerCase())
      : goals;

    if (selected.length === 0) {
      return {
        as_of: asOf,
        portfolio_value: portfolioValue,
        assumption,
        goals: [],
        total_required_monthly: 0,
        monthly_investable: profile.monthly_investable,
        surplus_or_shortfall: null,
        disclaimer: DISCLAIMER,
        note: args.goal_name
          ? `No goal named "${args.goal_name}" on file.`
          : 'No goals on file yet — ask the user what they are saving towards, ' +
            'by when, and what it costs, then record it with save_financial_profile.',
        missing,
      };
    }

    // Targets first: the pro-rata split of the existing corpus needs all of them.
    const targets = selected.map((g) =>
      this.targetFor(g, profile, inflation, args.years_in_retirement, assumption),
    );
    const targetSum = targets.reduce((s, t) => s + (t?.target ?? 0), 0);

    const rows: GoalPlanRow[] = [];
    for (let i = 0; i < selected.length; i++) {
      const goal = selected[i];
      const t = targets[i];
      if (!t) continue; // target could not be established; reported via `missing`

      const share = targetSum > 0 ? (t.target / targetSum) * portfolioValue : 0;
      const plan = planGoal({
        target: t.target,
        existing: share,
        monthlyContribution: goal.monthly_contribution ?? 0,
        annualReturnPct: assumption.annual_return_pct,
        years: goal.years_away ?? 0,
      });

      rows.push({
        name: goal.name,
        kind: goal.kind,
        target: plan.target,
        years: plan.years,
        projected: plan.projected,
        gap: plan.gap,
        on_track: plan.on_track,
        required_monthly: plan.required_monthly,
        additional_monthly: plan.additional_monthly,
        basis: t.basis,
      });
    }

    const totalRequired = round2(
      rows.reduce((s, r) => s + r.required_monthly, 0),
    );
    const investable = profile.monthly_investable;

    return {
      as_of: asOf,
      portfolio_value: portfolioValue,
      assumption,
      goals: rows,
      total_required_monthly: totalRequired,
      monthly_investable: investable,
      surplus_or_shortfall:
        investable == null ? null : round2(investable - totalRequired),
      disclaimer: DISCLAIMER,
      note:
        portfolioValue > 0 && rows.length > 1
          ? 'The existing portfolio is split across goals pro-rata by target, ' +
            'since nothing earmarks a fund to a goal.'
          : undefined,
      missing,
    };
  };

  /**
   * What this goal needs in the rupees of the year it is needed.
   *
   * A stated target_amount is taken as already being in target-date money. A
   * present_cost is inflated — "college costs 20 lakh today" and "I need 20 lakh
   * in 2040" are different statements. Retirement, uniquely, can be derived from
   * expenses when the user has not put a number on it.
   */
  private targetFor(
    goal: ProfileGoal,
    profile: Awaited<ReturnType<typeof readProfile>>['profile'],
    inflationPct: number,
    yearsInRetirement: number | undefined,
    assumption: PlanGoalsResult['assumption'],
  ): { target: number; basis: string } | null {
    const years = goal.years_away ?? 0;

    if (goal.target_amount != null) {
      return { target: goal.target_amount, basis: 'stated target amount' };
    }

    if (goal.present_cost != null) {
      return {
        target: inflate(goal.present_cost, inflationPct, years),
        basis: `${goal.present_cost} in today's money, inflated at ${inflationPct}% for ${Math.round(years)}y`,
      };
    }

    if (goal.kind === 'retirement' && profile.monthly_expenses != null) {
      const yearsToRetirement = profile.years_to_retirement ?? years;
      const annualExpenseNow = profile.monthly_expenses * 12;
      const atRetirement = inflate(annualExpenseNow, inflationPct, yearsToRetirement);
      const span = yearsInRetirement ?? DEFAULT_YEARS_IN_RETIREMENT;
      return {
        target: retirementCorpus(
          atRetirement,
          span,
          assumption.annual_return_pct,
          inflationPct,
        ),
        basis:
          `current expenses of ${annualExpenseNow}/yr inflated at ${inflationPct}% ` +
          `to retirement, funding ${span} years`,
      };
    }

    return null;
  }

  /**
   * Assumed return: the user's figure, else the portfolio's own historical XIRR,
   * else a labelled fallback. The source is always returned so the answer can say
   * where the number came from rather than presenting it as fact.
   */
  private async resolveReturn(
    userId: string,
    args: PlanGoalsInput,
    asOf: string | null,
    portfolioValue: number,
  ): Promise<PlanGoalsResult['assumption']> {
    const inflation = args.inflation_pct ?? DEFAULT_INFLATION;

    if (args.annual_return_pct != null) {
      return {
        annual_return_pct: args.annual_return_pct,
        inflation_pct: inflation,
        source: 'user_supplied',
      };
    }

    if (asOf && portfolioValue > 0) {
      const txns: { txn_date: string; amount: string }[] = await this.db.query(
        `SELECT txn_date, amount FROM transactions
          WHERE user_id = $1 AND amount <> 0 AND txn_date <= $2
          ORDER BY txn_date ASC`,
        [userId, asOf],
      );
      if (txns.length >= 2) {
        const flows: Cashflow[] = txns.map((t) => ({
          date: t.txn_date,
          amount: num(t.amount),
        }));
        flows.push({ date: asOf, amount: portfolioValue });
        const rate = xirr(flows);
        if (rate != null) {
          return {
            annual_return_pct: rate,
            inflation_pct: inflation,
            source: 'historical_xirr',
          };
        }
      }
    }

    return {
      annual_return_pct: FALLBACK_RETURN,
      inflation_pct: inflation,
      source: 'default',
    };
  }
}

const DISCLAIMER =
  'Projections are arithmetic on the stated return and inflation assumptions, ' +
  'not predictions. Actual returns will differ.';
