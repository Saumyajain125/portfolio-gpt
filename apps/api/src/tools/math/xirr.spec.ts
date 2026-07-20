import { round2, round4 } from './money';
import { xirr, type Cashflow } from './xirr';

describe('money rounding', () => {
  it('rounds to 2 and 4 places', () => {
    expect(round2(1234.5678)).toBe(1234.57);
    expect(round4(0.123456)).toBe(0.1235);
    expect(round2(0.1 + 0.2)).toBe(0.3); // float-drift safe
  });
});

describe('xirr', () => {
  // Dates chosen 365/730 days apart (non-leap years) so results are exact.
  it('returns 10% for a single one-year 10% gain', () => {
    const flows: Cashflow[] = [
      { date: '2021-01-01', amount: -10000 },
      { date: '2022-01-01', amount: 11000 },
    ];
    expect(xirr(flows)).toBe(10);
  });

  it('returns 10% for a two-year 21% gain (compounded)', () => {
    const flows: Cashflow[] = [
      { date: '2021-01-01', amount: -1000 },
      { date: '2023-01-01', amount: 1210 }, // 1000 * 1.1^2
    ];
    expect(xirr(flows)).toBe(10);
  });

  it('handles a multi-cashflow SIP series deterministically', () => {
    const flows: Cashflow[] = [
      { date: '2021-01-01', amount: -50000 },
      { date: '2021-07-01', amount: -50000 },
      { date: '2022-01-01', amount: 110000 },
    ];
    const r = xirr(flows);
    expect(r).not.toBeNull();
    expect(r).toBeGreaterThan(0);
    // 13.44% — verified: NPV at this rate is ~0. Pinned to catch solver regressions.
    expect(r!).toBeCloseTo(13.44, 1);
  });

  it('returns a loss for a negative return', () => {
    const flows: Cashflow[] = [
      { date: '2021-01-01', amount: -10000 },
      { date: '2022-01-01', amount: 9000 },
    ];
    expect(xirr(flows)).toBe(-10);
  });

  it('returns null when the series has no sign change', () => {
    expect(
      xirr([
        { date: '2021-01-01', amount: -1000 },
        { date: '2022-01-01', amount: -500 },
      ]),
    ).toBeNull();
  });

  it('returns null for fewer than two cashflows', () => {
    expect(xirr([{ date: '2021-01-01', amount: -1000 }])).toBeNull();
  });
});
