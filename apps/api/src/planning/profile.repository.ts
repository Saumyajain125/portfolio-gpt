import type { DataSource } from 'typeorm';
import type { GetFinancialProfileResult, ProfileGoal } from 'shared';
import { num } from '../tools/math/money';
import { yearsBetween } from './planning';

type Profile = GetFinancialProfileResult['profile'];

const EMPTY_PROFILE: Profile = {
  current_age: null,
  retirement_age: null,
  years_to_retirement: null,
  monthly_income: null,
  monthly_expenses: null,
  monthly_investable: null,
  dependents: null,
  emergency_fund_months: null,
  risk_tolerance: null,
  tax_regime: null,
  notes: null,
};

const n = (v: string | null | undefined): number | null =>
  v == null ? null : num(v);

/** Today as an ISO date, so age and years-away are measured from one clock. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Read the user's profile and goals in the shape the tools return.
 *
 * Age is stored as a birth year rather than an age: an age recorded once is
 * wrong a year later, and a plan that quietly ages the user backwards is worse
 * than one that admits it doesn't know.
 */
export async function readProfile(
  db: DataSource,
  userId: string,
): Promise<{ profile: Profile; goals: ProfileGoal[] }> {
  const [row] = await db.query(
    `SELECT * FROM financial_profiles WHERE user_id = $1`,
    [userId],
  );

  const now = today();
  const thisYear = Number(now.slice(0, 4));

  const currentAge = row?.birth_year ? thisYear - Number(row.birth_year) : null;
  const retirementAge = row?.retirement_age ? Number(row.retirement_age) : null;

  const profile: Profile = row
    ? {
        current_age: currentAge,
        retirement_age: retirementAge,
        years_to_retirement:
          currentAge != null && retirementAge != null
            ? Math.max(retirementAge - currentAge, 0)
            : null,
        monthly_income: n(row.monthly_income),
        monthly_expenses: n(row.monthly_expenses),
        monthly_investable: n(row.monthly_investable),
        dependents: row.dependents == null ? null : Number(row.dependents),
        emergency_fund_months: n(row.emergency_fund_months),
        risk_tolerance: row.risk_tolerance ?? null,
        tax_regime: row.tax_regime ?? null,
        notes: row.notes ?? null,
      }
    : { ...EMPTY_PROFILE };

  const goalRows = await db.query(
    `SELECT * FROM goals WHERE user_id = $1 ORDER BY priority ASC, target_date ASC NULLS LAST`,
    [userId],
  );

  const goals: ProfileGoal[] = goalRows.map((g: Record<string, string>) => ({
    id: g.id,
    name: g.name,
    kind: g.kind as ProfileGoal['kind'],
    target_amount: n(g.target_amount),
    present_cost: n(g.present_cost),
    target_date: g.target_date ?? null,
    years_away: g.target_date
      ? Math.round(yearsBetween(now, g.target_date) * 100) / 100
      : null,
    priority: Number(g.priority),
    monthly_contribution: n(g.monthly_contribution),
  }));

  return { profile, goals };
}

/**
 * What the planner still needs. This is the elicitation list: the model asks for
 * these rather than assuming a value, which is the difference between a plan
 * built on the user's circumstances and one built on a default.
 */
export function missingFields(profile: Profile, goals: ProfileGoal[]): string[] {
  const missing: string[] = [];

  if (profile.current_age == null) missing.push('current_age');
  if (profile.monthly_investable == null) missing.push('monthly_investable');
  if (profile.monthly_expenses == null) missing.push('monthly_expenses');

  if (goals.length === 0) {
    missing.push('at_least_one_goal');
  } else {
    for (const g of goals) {
      if (g.target_date == null) missing.push(`target_date for "${g.name}"`);
      if (g.target_amount == null && g.present_cost == null && g.kind !== 'retirement') {
        missing.push(`target_amount or present_cost for "${g.name}"`);
      }
    }
  }

  // Retirement is the one goal whose target can be derived rather than stated —
  // but only from expenses and a retirement age.
  const retirement = goals.find((g) => g.kind === 'retirement');
  if (retirement && profile.retirement_age == null) missing.push('retirement_age');

  return missing;
}
