import { extractCams } from './cams.extractor';
import { parseTransactionRow } from './common-extractor';
import { parseCasDate, parseIndianNumber } from './numbers';
import { reconcile } from './reconcile';
import { detectRegistrar } from './registrar';
import { classifyTransaction } from './txn-type';
import type { PdfText } from './types';

// Synthetic CAMS statement text (the hand-verified fixture, R-1). Structure
// mirrors a text-extracted CAMS CAS: AMC line, folio, scheme+ISIN, ledger rows,
// closing balance.
const CAMS_TEXT: PdfText = {
  pages: [
    [
      'Consolidated Account Statement',
      'CAMS - Computer Age Management Services',
      '01-Apr-2023 To 31-Mar-2024',
      '',
      'HDFC Mutual Fund',
      'Folio No: 12345678 / 90',
      'HDFC Flexi Cap Fund - Growth ISIN: INF179K01608',
      'Opening Unit Balance: 0.000',
      '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 76.4526',
      '10-May-2023 SIP Purchase 5,000.00 72.1200 69.3300 148.5726',
      '15-Jan-2024 Redemption 3,000.00 40.0000 75.0000 108.5726',
      '20-Feb-2024 *** Stamp Duty *** 0.25',
      'Closing Unit Balance: 108.5726 NAV on 31-Mar-2024: INR 80.1234 Market Value on 31-Mar-2024: INR 8,699.12',
      '',
      'Axis Mutual Fund',
      'Folio No: 99001122',
      'Axis ELSS Tax Saver Fund - Growth ISIN: INF846K01131',
      'Opening Unit Balance: 0.000',
      '05-Jun-2023 Purchase 25,000.00 500.0000 50.0000 500.0000',
      'Closing Unit Balance: 500.0000 NAV on 31-Mar-2024: INR 58.0000 Market Value on 31-Mar-2024: INR 29,000.00',
    ].join('\n'),
  ],
};

describe('number + date parsing', () => {
  it('parses Indian-grouped numbers', () => {
    expect(parseIndianNumber('1,23,456.78')).toBeCloseTo(123456.78, 2);
    expect(parseIndianNumber('(2,000.00)')).toBeCloseTo(-2000, 2);
    expect(parseIndianNumber('')).toBe(0);
  });
  it('parses CAS dates to ISO', () => {
    expect(parseCasDate('10-Apr-2023')).toBe('2023-04-10');
    expect(parseCasDate('bogus')).toBeNull();
  });
});

describe('transaction classification', () => {
  it('routes descriptions to canonical types', () => {
    expect(classifyTransaction('SIP Purchase')).toBe('PURCHASE_SIP');
    expect(classifyTransaction('Purchase')).toBe('PURCHASE');
    expect(classifyTransaction('Redemption')).toBe('REDEMPTION');
    expect(classifyTransaction('*** Stamp Duty ***')).toBe('STAMP_DUTY');
    expect(classifyTransaction('Switch In')).toBe('SWITCH_IN');
    expect(classifyTransaction('Opening Balance')).toBeNull();
  });
});

describe('parseTransactionRow', () => {
  it('parses a full ledger row', () => {
    const txn = parseTransactionRow(
      '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 76.4526',
    );
    expect(txn).toEqual({
      date: '2023-04-10',
      type: 'PURCHASE_SIP',
      amount: 5000,
      units: 76.4526,
      nav: 65.4012,
    });
  });
  it('parses a cash-only stamp-duty row', () => {
    const txn = parseTransactionRow('20-Feb-2024 *** Stamp Duty *** 0.25');
    expect(txn).toMatchObject({ type: 'STAMP_DUTY', amount: 0.25, units: 0 });
  });
});

describe('registrar detection', () => {
  it('identifies CAMS', () => {
    expect(detectRegistrar(CAMS_TEXT)).toBe('CAMS');
  });
  it('throws on unknown layout', () => {
    expect(() => detectRegistrar({ pages: ['random text'] })).toThrow();
  });
});

describe('CAMS extraction', () => {
  const statement = extractCams(CAMS_TEXT);

  it('extracts statement period', () => {
    expect(statement.statementFrom).toBe('2023-04-01');
    expect(statement.statementTo).toBe('2024-03-31');
  });

  it('extracts two folios with their AMCs', () => {
    expect(statement.folios).toHaveLength(2);
    expect(statement.folios[0]).toMatchObject({
      folioNo: '12345678 / 90',
      amc: 'HDFC Mutual Fund',
    });
    expect(statement.folios[1]).toMatchObject({
      folioNo: '99001122',
      amc: 'Axis Mutual Fund',
    });
  });

  it('extracts schemes with ISIN and transactions', () => {
    const scheme = statement.folios[0].schemes[0];
    expect(scheme.isin).toBe('INF179K01608');
    expect(scheme.transactions).toHaveLength(4);
    expect(scheme.closingUnits).toBeCloseTo(108.5726, 4);
    expect(scheme.closingNav).toBeCloseTo(80.1234, 4);
  });

  it('reconciles ledger units against the stated closing balance', () => {
    // Ledger: +76.4526 +72.1200 -40.0000 = 108.5726 → matches, no warnings.
    expect(reconcile(statement)).toHaveLength(0);
  });
});

describe('reconciliation mismatch', () => {
  it('warns when the ledger disagrees with the stated closing balance', () => {
    const bad = extractCams(CAMS_TEXT);
    bad.folios[0].schemes[0].closingUnits = 200; // force a mismatch
    const warnings = reconcile(bad);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].code).toBe('ERR_RECONCILE');
  });
});

/**
 * Every fixture above opens at 0.000, which is only true for a since-inception
 * statement. A CAS normally covers a period, so any holding that predates
 * `statement_from` opens non-zero — and reconciling the ledger against zero
 * reported ERR_RECONCILE for every one of them.
 */
describe('opening balance (period statements)', () => {
  const PERIOD_TEXT: PdfText = {
    pages: [
      [
        'Consolidated Account Statement',
        'CAMS - Computer Age Management Services',
        '01-Apr-2023 To 31-Mar-2024',
        '',
        'HDFC Mutual Fund',
        'Folio No: 12345678 / 90',
        'HDFC Flexi Cap Fund - Growth ISIN: INF179K01608',
        'Opening Unit Balance: 1,000.0000',
        '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 1,076.4526',
        'Closing Unit Balance: 1,076.4526 NAV on 31-Mar-2024: INR 80.1234',
      ].join('\n'),
    ],
  };

  it('reads the stated opening balance', () => {
    const s = extractCams(PERIOD_TEXT).folios[0].schemes[0];
    expect(s.openingUnits).toBeCloseTo(1000, 4);
    expect(s.closingUnits).toBeCloseTo(1076.4526, 4);
  });

  it('reconciles opening + ledger against closing, with no false warning', () => {
    expect(reconcile(extractCams(PERIOD_TEXT))).toHaveLength(0);
  });

  it('still catches a genuine mismatch on a period statement', () => {
    const bad = extractCams(PERIOD_TEXT);
    bad.folios[0].schemes[0].closingUnits = 2000;
    expect(reconcile(bad)[0].code).toBe('ERR_RECONCILE');
  });

  it('does not mistake the opening line for a transaction', () => {
    expect(extractCams(PERIOD_TEXT).folios[0].schemes[0].transactions).toHaveLength(1);
  });
});

/**
 * The tie-break used to compare `indexOf('kfin')` with `indexOf('cams')`. Either
 * can be -1 while its registrar still matched — "Computer Age Management"
 * contains no "cams", "Karvy" no "kfin" — so a -1 won the comparison and
 * selected the wrong registrar.
 */
describe('registrar detection when both are named', () => {
  const head = (text: string): PdfText => ({ pages: [text] });

  it('picks KFintech when only its expanded CAMS name appears', () => {
    expect(
      detectRegistrar(head('KFintech Consolidated Statement\nComputer Age Management Services')),
    ).toBe('KFINTECH');
  });

  it('picks CAMS when CAMS is branded first', () => {
    expect(
      detectRegistrar(head('CAMS Consolidated Statement\nalso serviced by KFintech')),
    ).toBe('CAMS');
  });

  it('picks KFintech from the Karvy alias against a CAMS mention', () => {
    expect(detectRegistrar(head('Karvy Fintech statement\nCAMS boilerplate'))).toBe(
      'KFINTECH',
    );
  });
});
