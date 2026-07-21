/**
 * The frozen evaluation portfolio (EVALUATION.md §15.1). A dedicated, deterministic
 * user — separate from the public demo user so demo activity can never drift the
 * expected numbers. Holdings and transactions are hand-chosen so derived values
 * (total value, allocation, XIRR) are stable and verifiable.
 *
 * All schemes reference the seeded reference table + corpus (run seed:schemes and
 * seed:corpus first).
 */
export const EVAL_USER_ID = '00000000-0000-4000-8000-0000000000e5';
export const EVAL_AS_OF = '2024-03-31';

export interface EvalHolding {
  schemeCode: string;
  folioNo: string;
  amc: string;
  units: number;
  nav: number;
}

export interface EvalTxn {
  schemeCode: string;
  folioNo: string;
  date: string;
  type: string;
  /** Signed for XIRR: investments negative. */
  amount: number;
  units: number;
  nav: number;
}

export const EVAL_HOLDINGS: EvalHolding[] = [
  { schemeCode: '118955', folioNo: 'EVAL0001', amc: 'HDFC Mutual Fund', units: 1000, nav: 80.1234 },
  { schemeCode: '120503', folioNo: 'EVAL0002', amc: 'Axis Mutual Fund', units: 500, nav: 58.0 },
  { schemeCode: '118778', folioNo: 'EVAL0003', amc: 'Nippon India Mutual Fund', units: 400, nav: 120.5 },
  { schemeCode: '118825', folioNo: 'EVAL0004', amc: 'Mirae Asset Mutual Fund', units: 300, nav: 90.0 },
  { schemeCode: '119063', folioNo: 'EVAL0005', amc: 'HDFC Mutual Fund', units: 2000, nav: 12.0 },
];

// One purchase per scheme; the terminal value is the current holding value at
// EVAL_AS_OF (added by the XIRR tool), so returns are well-defined and stable.
export const EVAL_TXNS: EvalTxn[] = [
  { schemeCode: '118955', folioNo: 'EVAL0001', date: '2023-04-01', type: 'PURCHASE', amount: -60000, units: 1000, nav: 60.0 },
  { schemeCode: '120503', folioNo: 'EVAL0002', date: '2023-06-01', type: 'PURCHASE', amount: -25000, units: 500, nav: 50.0 },
  { schemeCode: '118778', folioNo: 'EVAL0003', date: '2023-05-01', type: 'PURCHASE', amount: -40000, units: 400, nav: 100.0 },
  { schemeCode: '118825', folioNo: 'EVAL0004', date: '2023-07-01', type: 'PURCHASE', amount: -25000, units: 300, nav: 83.3333 },
  { schemeCode: '119063', folioNo: 'EVAL0005', date: '2023-04-15', type: 'PURCHASE', amount: -23000, units: 2000, nav: 11.5 },
];

/** Derived totals, for reference in case authoring (verified by seed:eval --report). */
export const EVAL_TOTAL_VALUE = EVAL_HOLDINGS.reduce((s, h) => s + h.units * h.nav, 0); // 208323.40
