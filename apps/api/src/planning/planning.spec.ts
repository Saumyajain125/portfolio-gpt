import {
  futureValue,
  inflate,
  monthlyRate,
  planGoal,
  requiredMonthlySip,
  retirementCorpus,
  sipFutureValue,
  yearsBetween,
} from './planning';

describe('compounding', () => {
  it('uses an effective monthly rate, not the nominal twelfth', () => {
    // (1.12)^(1/12)-1 = 0.94888%, not 1%. The naive r/12 turns a 12%
    // assumption into 12.68% and compounds the error every year.
    expect(monthlyRate(12)).toBeCloseTo(0.0094888, 7);
    expect(monthlyRate(12)).toBeLessThan(0.01);
  });

  it('compounds a lump sum', () => {
    expect(futureValue(100000, 12, 10)).toBeCloseTo(310584.82, 0);
  });

  it('handles a zero rate without dividing by zero', () => {
    expect(sipFutureValue(10000, 0, 5)).toBe(600000);
    expect(requiredMonthlySip(600000, 0, 0, 5)).toBeCloseTo(10000, 6);
  });

  it('accumulates a SIP as an ordinary annuity', () => {
    // 12 monthly contributions of 10,000 at 12% p.a. land just above 1.2L.
    const fv = sipFutureValue(10000, 12, 1);
    expect(fv).toBeGreaterThan(120000);
    expect(fv).toBeLessThan(127000);
  });
});

describe('requiredMonthlySip', () => {
  it('is the inverse of the SIP accumulation', () => {
    const needed = requiredMonthlySip(1_00_00_000, 0, 12, 20);
    expect(sipFutureValue(needed, 12, 20)).toBeCloseTo(1_00_00_000, 0);
  });

  it('counts what is already invested', () => {
    const withNothing = requiredMonthlySip(1_00_00_000, 0, 12, 20);
    const withCorpus = requiredMonthlySip(1_00_00_000, 10_00_000, 12, 20);
    expect(withCorpus).toBeLessThan(withNothing);
  });

  it('asks for nothing when the existing corpus already gets there', () => {
    expect(requiredMonthlySip(10_00_000, 50_00_000, 8, 10)).toBe(0);
  });

  it('asks for the whole gap when the goal is due now', () => {
    expect(requiredMonthlySip(5_00_000, 1_00_000, 10, 0)).toBeCloseTo(400000, 2);
  });
});

describe('inflation', () => {
  it('restates a present cost in future rupees', () => {
    // 20L at 6% for 15 years — the number a parent quoting today's college fee
    // actually has to fund.
    expect(inflate(20_00_000, 6, 15)).toBeCloseTo(4793116.39, 1);
  });
});

/**
 * Withdrawals rise with prices, so discounting them at the nominal return
 * overstates what a corpus supports — the standard way a retirement number comes
 * out far too small.
 */
describe('retirementCorpus', () => {
  it('needs more than a nominal-return annuity would suggest', () => {
    const real = retirementCorpus(12_00_000, 25, 8, 6);
    const nominalOnly = 12_00_000 * ((1 - Math.pow(1.08, -25)) / 0.08);
    expect(real).toBeGreaterThan(nominalOnly);
  });

  it('falls back to a plain sum when return equals inflation', () => {
    expect(retirementCorpus(10_00_000, 20, 6, 6)).toBeCloseTo(2_00_00_000, 0);
  });

  it('supports a longer retirement with a larger corpus', () => {
    expect(retirementCorpus(12_00_000, 30, 8, 6)).toBeGreaterThan(
      retirementCorpus(12_00_000, 20, 8, 6),
    );
  });
});

describe('yearsBetween', () => {
  it('measures forward in years', () => {
    expect(yearsBetween('2024-01-01', '2044-01-01')).toBeCloseTo(20, 1);
  });

  it('goes negative for a date already past', () => {
    expect(yearsBetween('2024-01-01', '2020-01-01')).toBeLessThan(0);
  });
});

describe('planGoal', () => {
  const base = {
    target: 1_00_00_000,
    existing: 10_00_000,
    monthlyContribution: 15_000,
    annualReturnPct: 12,
    years: 20,
  };

  it('reports the shortfall and what would close it', () => {
    const plan = planGoal(base);
    expect(plan.projected).toBeGreaterThan(0);
    expect(plan.required_monthly).toBeGreaterThan(0);
    expect(plan.gap + plan.projected).toBeCloseTo(plan.target, 0);
  });

  it('required_monthly is the total, additional_monthly the top-up', () => {
    const plan = planGoal(base);
    expect(plan.additional_monthly).toBeCloseTo(
      Math.max(plan.required_monthly - base.monthlyContribution, 0),
      2,
    );
  });

  it('calls a comfortably funded goal on track and asks for nothing more', () => {
    const plan = planGoal({ ...base, existing: 5_00_00_000 });
    expect(plan.on_track).toBe(true);
    expect(plan.required_monthly).toBe(0);
    expect(plan.additional_monthly).toBe(0);
  });

  it('does not report a rounding artefact as a shortfall', () => {
    const needed = requiredMonthlySip(1_00_00_000, 0, 12, 20);
    const plan = planGoal({ ...base, existing: 0, monthlyContribution: needed });
    expect(plan.on_track).toBe(true);
  });

  it('treats an overdue goal as due now rather than compounding backwards', () => {
    const plan = planGoal({ ...base, years: -3 });
    expect(plan.years).toBe(0);
    expect(plan.projected).toBeCloseTo(base.existing, 0);
  });
});
