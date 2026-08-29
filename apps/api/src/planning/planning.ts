import { round2 } from '../tools/math/money';

/**
 * Goal-planning arithmetic. Every figure the agent states about a goal is
 * computed here (AD-3), on assumptions the caller supplies and the answer
 * repeats back — none of this is a forecast, and nothing here knows what markets
 * will do.
 *
 * Compounding uses an effective monthly rate `(1+r)^(1/12)-1`, not `r/12`, for
 * the same reason projection.ts does: the naive form turns a 12% assumption into
 * 12.68% and compounds the error every year of a 25-year plan.
 */
export function monthlyRate(annualPct: number): number {
  return Math.pow(1 + annualPct / 100, 1 / 12) - 1;
}

/** What a lump sum becomes after `years` at `annualPct`. */
export function futureValue(present: number, annualPct: number, years: number): number {
  return present * Math.pow(1 + annualPct / 100, years);
}

/**
 * What a monthly contribution accumulates to over `years` — an ordinary annuity,
 * contributions at month end, matching how a SIP debits.
 */
export function sipFutureValue(
  monthly: number,
  annualPct: number,
  years: number,
): number {
  const r = monthlyRate(annualPct);
  const n = Math.round(years * 12);
  if (n <= 0) return 0;
  if (r === 0) return monthly * n;
  return monthly * ((Math.pow(1 + r, n) - 1) / r);
}

/**
 * Monthly contribution needed to reach `target` in `years`, given what is
 * already invested towards it. Returns 0 when the existing corpus alone gets
 * there — the honest answer to "how much more must I save" is sometimes none.
 */
export function requiredMonthlySip(
  target: number,
  existing: number,
  annualPct: number,
  years: number,
): number {
  const fromExisting = futureValue(existing, annualPct, years);
  const shortfall = target - fromExisting;
  if (shortfall <= 0) return 0;

  const r = monthlyRate(annualPct);
  const n = Math.round(years * 12);
  if (n <= 0) return shortfall; // due now: the whole gap, immediately
  if (r === 0) return shortfall / n;
  return shortfall / ((Math.pow(1 + r, n) - 1) / r);
}

/** Today's cost of something, restated in the rupees of `years` from now. */
export function inflate(presentCost: number, inflationPct: number, years: number): number {
  return presentCost * Math.pow(1 + inflationPct / 100, years);
}

/**
 * Corpus needed at retirement to fund an inflating expense for `yearsInRetirement`.
 *
 * Uses the inflation-adjusted (real) return during retirement rather than the
 * nominal one: withdrawals rise with prices, so a nominal-return annuity
 * overstates what the corpus can support — the classic way a retirement number
 * comes out far too small.
 */
export function retirementCorpus(
  annualExpenseAtRetirement: number,
  yearsInRetirement: number,
  postRetirementReturnPct: number,
  inflationPct: number,
): number {
  const real =
    (1 + postRetirementReturnPct / 100) / (1 + inflationPct / 100) - 1;
  if (Math.abs(real) < 1e-9) return annualExpenseAtRetirement * yearsInRetirement;
  // Present value of a growing withdrawal stream, in retirement-date rupees.
  return (
    annualExpenseAtRetirement * ((1 - Math.pow(1 + real, -yearsInRetirement)) / real)
  );
}

/** Whole years between two ISO dates; negative when the target is past. */
export function yearsBetween(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00Z`).getTime();
  const to = new Date(`${toIso}T00:00:00Z`).getTime();
  return (to - from) / (365.2425 * 24 * 60 * 60 * 1000);
}

export interface GoalPlanInput {
  /** Rupees required at the target date. */
  target: number;
  /** Already invested and earmarked for this goal. */
  existing: number;
  /** Contribution the user is already making each month. */
  monthlyContribution: number;
  annualReturnPct: number;
  years: number;
}

export interface GoalPlan {
  target: number;
  years: number;
  projected: number;
  gap: number;
  on_track: boolean;
  /** Total monthly contribution needed — not the extra on top of the current one. */
  required_monthly: number;
  /** How much more per month than the user is contributing today. */
  additional_monthly: number;
}

/** Where a goal stands: what it needs, what it is on course for, and the gap. */
export function planGoal(input: GoalPlanInput): GoalPlan {
  const { target, existing, monthlyContribution, annualReturnPct, years } = input;
  const y = Math.max(years, 0);

  const projected =
    futureValue(existing, annualReturnPct, y) +
    sipFutureValue(monthlyContribution, annualReturnPct, y);

  const gap = target - projected;
  const required = requiredMonthlySip(target, existing, annualReturnPct, y);

  return {
    target: round2(target),
    years: Math.round(y * 100) / 100,
    projected: round2(projected),
    gap: round2(gap),
    // A goal already covered is on track; the 0.5% tolerance keeps a rounding
    // artefact from reporting a ₹3 shortfall on a ₹1 crore goal.
    on_track: gap <= Math.abs(target) * 0.005,
    required_monthly: round2(required),
    additional_monthly: round2(Math.max(required - monthlyContribution, 0)),
  };
}
