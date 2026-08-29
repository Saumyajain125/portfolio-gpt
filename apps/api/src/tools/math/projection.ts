import { round2 } from './money';
import type { ProjectionYear } from 'shared';

/**
 * Deterministic compounding for TOOL-8. This is arithmetic on a stated
 * assumption, not a forecast: the caller supplies the rate, this returns what
 * that rate implies. Keeping it here (rather than in the handler, and never in
 * the model) means the projection a user is shown is unit-tested like any other
 * number the system reports (AD-3).
 *
 * The annual rate is converted to an effective monthly rate — (1+r)^(1/12)−1,
 * not r/12 — so a 12% assumption compounds to exactly 12% over a year rather
 * than 12.68%. Contributions are added at the end of each month (ordinary
 * annuity), the conservative convention.
 */
export function projectSchedule(
  startingValue: number,
  annualReturnPct: number,
  years: number,
  monthlyContribution: number,
): ProjectionYear[] {
  const monthlyRate = Math.pow(1 + annualReturnPct / 100, 1 / 12) - 1;
  let value = startingValue;
  let contributed = 0;
  const schedule: ProjectionYear[] = [];

  for (let year = 1; year <= years; year++) {
    for (let month = 0; month < 12; month++) {
      value = value * (1 + monthlyRate) + monthlyContribution;
      contributed += monthlyContribution;
    }
    schedule.push({
      year,
      contributed: round2(contributed),
      projected_value: round2(value),
    });
  }

  return schedule;
}

/**
 * The what-if rates to run alongside the base assumption. A single projected
 * number reads as a prediction; a band makes the sensitivity to the assumption
 * visible, which is the honest way to show it. Defaults to ±5 percentage points.
 */
export function scenarioRates(baseRatePct: number, overrides?: number[]): number[] {
  const extra = overrides?.length
    ? overrides
    : [round2(baseRatePct - 5), round2(baseRatePct + 5)];
  // Base first, de-duplicated, so the caller can always read scenarios[0] as the
  // assumption actually being asserted.
  const seen = new Set([baseRatePct]);
  const rates = [baseRatePct];
  for (const rate of extra) {
    if (!seen.has(rate)) {
      seen.add(rate);
      rates.push(rate);
    }
  }
  return rates;
}

/** Label for a what-if rate, relative to the base assumption. */
export function scenarioLabel(ratePct: number, baseRatePct: number): string {
  if (ratePct === baseRatePct) return `assumed ${ratePct}% p.a.`;
  const delta = round2(ratePct - baseRatePct);
  const sign = delta > 0 ? '+' : '−';
  return `${ratePct}% p.a. (${sign}${Math.abs(delta)}pp)`;
}
