import { round2 } from './money';

export interface Cashflow {
  /** ISO yyyy-mm-dd. */
  date: string;
  /** Signed: outflows (investments) negative, inflows (redemptions, terminal value) positive. */
  amount: number;
}

const MS_PER_YEAR = 365 * 24 * 60 * 60 * 1000;
const MAX_ITER = 100;
const TOL = 1e-7;

function yearsFrom(t0: number, date: string): number {
  return (Date.parse(date) - t0) / MS_PER_YEAR;
}

function npv(rate: number, flows: Cashflow[], t0: number): number {
  let sum = 0;
  for (const f of flows) sum += f.amount / Math.pow(1 + rate, yearsFrom(t0, f.date));
  return sum;
}

function dNpv(rate: number, flows: Cashflow[], t0: number): number {
  let sum = 0;
  for (const f of flows) {
    const t = yearsFrom(t0, f.date);
    sum += (-t * f.amount) / Math.pow(1 + rate, t + 1);
  }
  return sum;
}

/**
 * Extended internal rate of return as a percentage (e.g. 14.2), or null when the
 * series can't yield one. Newton–Raphson with a bracketed bisection fallback when
 * NR diverges or leaves the valid domain (rate > -1). Computed in TypeScript —
 * never by the model (AD-3, PRD TOOL-3).
 */
export function xirr(flows: Cashflow[]): number | null {
  if (flows.length < 2) return null;
  const hasPositive = flows.some((f) => f.amount > 0);
  const hasNegative = flows.some((f) => f.amount < 0);
  if (!hasPositive || !hasNegative) return null;

  const sorted = [...flows].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const t0 = Date.parse(sorted[0].date);

  // Newton–Raphson from a 10% guess.
  let rate = 0.1;
  for (let i = 0; i < MAX_ITER; i++) {
    const value = npv(rate, sorted, t0);
    if (Math.abs(value) < TOL) return round2(rate * 100);
    const deriv = dNpv(rate, sorted, t0);
    if (deriv === 0) break;
    const next = rate - value / deriv;
    if (!Number.isFinite(next) || next <= -1) break; // left the valid domain
    if (Math.abs(next - rate) < TOL) return round2(next * 100);
    rate = next;
  }

  return bisect(sorted, t0);
}

/** Bracketed bisection over (-0.9999, 100] — robust when Newton–Raphson fails. */
function bisect(flows: Cashflow[], t0: number): number | null {
  let lo = -0.9999;
  let hi = 100;
  let flo = npv(lo, flows, t0);
  let fhi = npv(hi, flows, t0);
  if (flo * fhi > 0) return null; // no sign change → no bracketed root

  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fmid = npv(mid, flows, t0);
    if (Math.abs(fmid) < TOL || (hi - lo) / 2 < TOL) return round2(mid * 100);
    if (flo * fmid < 0) {
      hi = mid;
      fhi = fmid;
    } else {
      lo = mid;
      flo = fmid;
    }
  }
  return round2(((lo + hi) / 2) * 100);
}
