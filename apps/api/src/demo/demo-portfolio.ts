/**
 * The synthetic demo portfolio (FR-30, R-8). Loaded into a visitor's session by
 * POST /api/demo/seed so the whole product is usable without uploading a real
 * statement. Deliberately spans categories and market caps — and includes two
 * flexicaps — so all twelve reference queries (PRD §6.2) resolve. Every scheme
 * has a seeded factsheet in the corpus, so retrieval/citations work too.
 */
export const DEMO_AS_OF = '2024-03-31';

export interface DemoHolding {
  schemeCode: string;
  folioNo: string;
  amc: string;
  units: number;
  nav: number;
}

export interface DemoTxn {
  schemeCode: string;
  folioNo: string;
  date: string;
  type: string;
  amount: number; // signed for XIRR: investments negative
  units: number;
  nav: number;
}

export const DEMO_HOLDINGS: DemoHolding[] = [
  { schemeCode: '118955', folioNo: 'DEMO1001', amc: 'HDFC Mutual Fund', units: 3200, nav: 80.1234 },
  { schemeCode: '122639', folioNo: 'DEMO1002', amc: 'PPFAS Mutual Fund', units: 4000, nav: 62.5 },
  { schemeCode: '120503', folioNo: 'DEMO1003', amc: 'Axis Mutual Fund', units: 2500, nav: 58.0 },
  { schemeCode: '118778', folioNo: 'DEMO1004', amc: 'Nippon India Mutual Fund', units: 900, nav: 120.5 },
  { schemeCode: '125497', folioNo: 'DEMO1005', amc: 'SBI Mutual Fund', units: 700, nav: 140.0 },
  { schemeCode: '118825', folioNo: 'DEMO1006', amc: 'Mirae Asset Mutual Fund', units: 1500, nav: 90.0 },
  { schemeCode: '112090', folioNo: 'DEMO1007', amc: 'Kotak Mahindra Mutual Fund', units: 1200, nav: 95.0 },
  { schemeCode: '119063', folioNo: 'DEMO1008', amc: 'HDFC Mutual Fund', units: 6000, nav: 12.0 },
  { schemeCode: '120716', folioNo: 'DEMO1009', amc: 'UTI Mutual Fund', units: 2000, nav: 30.0 },
];

// A short SIP-style ledger per scheme so XIRR and invested-vs-current queries work.
export const DEMO_TXNS: DemoTxn[] = [
  { schemeCode: '118955', folioNo: 'DEMO1001', date: '2023-04-01', type: 'PURCHASE_SIP', amount: -100000, units: 1600, nav: 62.5 },
  { schemeCode: '118955', folioNo: 'DEMO1001', date: '2023-10-01', type: 'PURCHASE_SIP', amount: -110000, units: 1600, nav: 68.75 },
  { schemeCode: '122639', folioNo: 'DEMO1002', date: '2023-04-01', type: 'PURCHASE_SIP', amount: -120000, units: 2400, nav: 50.0 },
  { schemeCode: '122639', folioNo: 'DEMO1002', date: '2023-10-01', type: 'PURCHASE_SIP', amount: -88000, units: 1600, nav: 55.0 },
  { schemeCode: '120503', folioNo: 'DEMO1003', date: '2023-05-01', type: 'PURCHASE', amount: -120000, units: 2500, nav: 48.0 },
  { schemeCode: '118778', folioNo: 'DEMO1004', date: '2023-05-01', type: 'PURCHASE', amount: -90000, units: 900, nav: 100.0 },
  { schemeCode: '125497', folioNo: 'DEMO1005', date: '2023-06-01', type: 'PURCHASE', amount: -84000, units: 700, nav: 120.0 },
  { schemeCode: '118825', folioNo: 'DEMO1006', date: '2023-07-01', type: 'PURCHASE', amount: -120000, units: 1500, nav: 80.0 },
  { schemeCode: '112090', folioNo: 'DEMO1007', date: '2023-07-01', type: 'PURCHASE', amount: -102000, units: 1200, nav: 85.0 },
  { schemeCode: '119063', folioNo: 'DEMO1008', date: '2023-04-15', type: 'PURCHASE', amount: -69000, units: 6000, nav: 11.5 },
  { schemeCode: '120716', folioNo: 'DEMO1009', date: '2023-04-15', type: 'PURCHASE', amount: -50000, units: 2000, nav: 25.0 },
];
