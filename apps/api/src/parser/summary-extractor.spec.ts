import { amcFromSchemeName } from './amc';
import { reconcile } from './reconcile';
import { extractSummary, isSummaryStatement } from './summary-extractor';
import type { PdfText } from './types';

/**
 * The Consolidated Account Summary layout, with fictional folios, ISINs and
 * amounts. Structure is what matters and is reproduced faithfully: the address
 * block interleaved with the boilerplate column, the table header split across
 * two lines, rows whose scheme names wrap onto one or two continuation lines,
 * and the Total row.
 */
const SUMMARY: PdfText = {
  pages: [
    [
      'Consolidated Account Summary',
      'As on 29-Aug-2026',
      'Email Id: someone@example.com The Consolidated Account Summary is brought to you as an investor',
      'friendly initiative by CAMS and KFintech, and lists the balances and',
      'A TEST INVESTOR valuation of Mutual Funds in which you are holding investments. The',
      'JAIPUR - 302029',
      'Mobile: 9000000000',
      'Folio No. ISIN Scheme Name Cost Value Unit Balance NAV Date NAV Market Value Registrar',
      '(INR) (INR) (INR)',
      '32299490/68 INF179KA1RW5 HACG1G - HDFC Small Cap Fund - Direct 90,500.000 591.427 28-Aug-2026 161.226 95,353.41 CAMS',
      'Growth Plan (Demat)',
      '488370525285/0 INF204K01E54 RMFGFAGG - NIPPON INDIA GROWTH MID 147,300.000 32.743 28-Aug-2026 5,045.8416 165,215.99 KFINTECH',
      'CAP FUND - DIRECT GROWTH PLAN',
      'GROWTH OPTION (Demat)',
      '15647767 INF879O01027 PP001ZG - Parag Parikh Flexi Cap Fund - 220,000.000 2,455.317 28-Aug-2026 91.1767 223,867.70 CAMS',
      'Direct Plan Growth (formerly Parag Parikh',
      'Long Term Value Fund) (Demat)',
      'Total 457,800.00 484,437.10',
      'Page 1 of 2',
      'CAMSCASWS-290826195013 Version:V3.5 Live-1017',
    ].join('\n'),
    ['Consolidated Account Summary', 'As on 29-Aug-2026', 'Loads and Fees', 'Page 2 of 2'].join('\n'),
  ],
};

describe('summary statement detection', () => {
  it('recognises a Consolidated Account Summary', () => {
    expect(isSummaryStatement(SUMMARY)).toBe(true);
  });

  it('does not claim a detailed CAS', () => {
    expect(
      isSummaryStatement({
        pages: ['Consolidated Account Statement\nFolio No: 12345678\nOpening Unit Balance: 0.000'],
      }),
    ).toBe(false);
  });
});

describe('summary extraction', () => {
  const statement = extractSummary(SUMMARY, 'CAMS');

  it('extracts one folio per folio number', () => {
    expect(statement.folios).toHaveLength(3);
    expect(statement.folios.map((f) => f.folioNo)).toEqual([
      '32299490/68',
      '488370525285/0',
      '15647767',
    ]);
  });

  it('reassembles a scheme name wrapped over continuation lines', () => {
    expect(statement.folios[1].schemes[0].rawName).toBe(
      'NIPPON INDIA GROWTH MID CAP FUND - DIRECT GROWTH PLAN GROWTH OPTION',
    );
  });

  it('strips the RTA product code and the (Demat) marker', () => {
    expect(statement.folios[0].schemes[0].rawName).toBe(
      'HDFC Small Cap Fund - Direct Growth Plan',
    );
  });

  it('keeps bracketed former names that belong to the scheme', () => {
    expect(statement.folios[2].schemes[0].rawName).toBe(
      'Parag Parikh Flexi Cap Fund - Direct Plan Growth (formerly Parag Parikh Long Term Value Fund)',
    );
  });

  it('reads units, NAV and ISIN off the row', () => {
    const s = statement.folios[1].schemes[0];
    expect(s.isin).toBe('INF204K01E54');
    expect(s.closingUnits).toBeCloseTo(32.743, 3);
    expect(s.closingNav).toBeCloseTo(5045.8416, 4);
  });

  it('values holdings at the row NAV date, not the "As on" date', () => {
    expect(statement.statementTo).toBe('2026-08-29');
    expect(statement.asOf).toBe('2026-08-28');
  });

  it('reproduces the stated market-value total', () => {
    const total = statement.folios
      .flatMap((f) => f.schemes)
      .reduce((sum, s) => sum + s.closingUnits * (s.closingNav ?? 0), 0);
    expect(total).toBeCloseTo(484437.1, 1); // the PDF's own Total row
  });

  it('carries no ledger, so no transactions are invented', () => {
    expect(statement.folios.flatMap((f) => f.schemes).every((s) => s.transactions.length === 0)).toBe(
      true,
    );
  });

  it('does not treat the Total row or page footer as a holding', () => {
    const names = statement.folios.flatMap((f) => f.schemes).map((s) => s.rawName);
    expect(names.some((n) => /total|page|version/i.test(n))).toBe(false);
  });

  /**
   * Reconciling a stated balance against an empty ledger reports every holding
   * as a mismatch. A summary has no ledger, so there is nothing to check.
   */
  it('raises no reconciliation warnings for a ledger-less statement', () => {
    expect(reconcile(statement)).toHaveLength(0);
  });
});

/** The summary layout has no AMC column; it is recovered from the scheme name. */
describe('AMC recovery from scheme names', () => {
  it('reads the fund house off the name, normalising case', () => {
    expect(amcFromSchemeName('NIPPON INDIA GROWTH MID CAP FUND')).toBe(
      'Nippon India Mutual Fund',
    );
    expect(amcFromSchemeName('HDFC Small Cap Fund - Direct Growth Plan')).toBe(
      'HDFC Mutual Fund',
    );
  });

  it('prefers the longer brand where two could match', () => {
    expect(amcFromSchemeName('Nippon India Growth Fund')).toBe('Nippon India Mutual Fund');
    expect(amcFromSchemeName('ICICI Prudential Bluechip Fund')).toBe(
      'ICICI Prudential Mutual Fund',
    );
  });

  it('returns null rather than guessing at an unknown brand', () => {
    expect(amcFromSchemeName('Northwind Capital Opportunities Fund')).toBeNull();
  });

  it('assigns the AMC onto the folio', () => {
    const s = extractSummary(SUMMARY, 'CAMS');
    expect(s.folios.map((f) => f.amc)).toEqual([
      'HDFC Mutual Fund',
      'Nippon India Mutual Fund',
      'Parag Parikh Mutual Fund',
    ]);
  });
});
