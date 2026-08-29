import { projectSchedule, scenarioLabel, scenarioRates } from './projection';

describe('projectSchedule', () => {
  it('compounds the annual rate to exactly that rate over one year', () => {
    // The point of the (1+r)^(1/12) monthly conversion: r/12 would return
    // 112,682.50 here — a 0.68pp silent overstatement that compounds every year.
    const [year1] = projectSchedule(100_000, 12, 1, 0);
    expect(year1.projected_value).toBe(112_000);
  });

  it('compounds across years', () => {
    const schedule = projectSchedule(208_323.4, 12, 10, 0);
    expect(schedule).toHaveLength(10);
    expect(schedule[9].projected_value).toBe(647_020.86);
    expect(schedule[9].contributed).toBe(0);
  });

  it('adds monthly contributions at the end of each month', () => {
    // Zero return isolates the annuity: 12 × 5,000 with nothing compounding.
    const [year1] = projectSchedule(0, 0, 1, 5_000);
    expect(year1.projected_value).toBe(60_000);
    expect(year1.contributed).toBe(60_000);
  });

  it('tracks cumulative contributions separately from value', () => {
    const schedule = projectSchedule(100_000, 10, 3, 1_000);
    expect(schedule[2].contributed).toBe(36_000);
    expect(schedule[2].projected_value).toBeGreaterThan(100_000 + 36_000);
  });

  it('handles a negative assumed return without going below zero contributions', () => {
    const [year1] = projectSchedule(100_000, -10, 1, 0);
    expect(year1.projected_value).toBe(90_000);
  });
});

describe('scenarioRates', () => {
  it('puts the base rate first and defaults to a ±5pp band', () => {
    expect(scenarioRates(12)).toEqual([12, 7, 17]);
  });

  it('uses supplied overrides, still base-first', () => {
    expect(scenarioRates(12, [8, 15])).toEqual([12, 8, 15]);
  });

  it('de-duplicates an override that equals the base', () => {
    expect(scenarioRates(12, [12, 15])).toEqual([12, 15]);
  });
});

describe('scenarioLabel', () => {
  it('marks the base rate as the assumption', () => {
    expect(scenarioLabel(12, 12)).toBe('assumed 12% p.a.');
  });

  it('labels others by their offset from the base', () => {
    expect(scenarioLabel(17, 12)).toBe('17% p.a. (+5pp)');
    expect(scenarioLabel(7, 12)).toBe('7% p.a. (−5pp)');
  });
});
