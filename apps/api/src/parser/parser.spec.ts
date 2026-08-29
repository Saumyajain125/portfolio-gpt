import { extractCams } from './cams.extractor';
import { assertExtracted } from './cas-parser.service';
import { parseTransactionRow } from './common-extractor';
import { parseCasDate, parseIndianNumber } from './numbers';
import { ParseError } from './parse-error';
import { reconcile } from './reconcile';
import { detectRegistrar } from './registrar';
import { normaliseFolioNo } from './text';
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
    // Folio numbers are normalised to one spelling across both layouts, so the
    // same folio from a summary and a detailed statement is one folio row.
    expect(statement.folios[0]).toMatchObject({
      folioNo: '12345678/90',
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

/**
 * The failure that made a real upload look successful: extraction returned an
 * empty statement, the document was marked PARSED with no warnings, and the
 * sidebar stayed empty with nothing recording why. A layout we cannot read is a
 * parse failure and has to be reported as ERR_FORMAT.
 */
describe('empty extraction is a failure, not a success', () => {
  const parse = (text: PdfText) => {
    const statement = extractCams(text);
    assertExtracted(statement);
    return statement;
  };

  const decryptable = (...lines: string[]): PdfText => ({
    pages: [['CAMS - Computer Age Management Services', ...lines].join('\n')],
  });

  it('rejects a statement where no folio matched', () => {
    expect(() => parse(decryptable('some layout we do not understand'))).toThrow(
      /no folios with holdings/i,
    );
  });

  it('reports ERR_FORMAT so the document is marked FAILED', () => {
    try {
      parse(decryptable('nothing here'));
      throw new Error('expected a ParseError');
    } catch (err) {
      expect((err as ParseError).code).toBe('ERR_FORMAT');
    }
  });

  it('rejects a folio header whose scheme blocks did not match', () => {
    // Extraction drops a folio that collected no schemes, so this reaches the
    // same guard rather than sliding through as a folio with nothing in it.
    expect(() =>
      parse(decryptable('HDFC Mutual Fund', 'Folio No: 12345678 / 90')),
    ).toThrow(/no folios with holdings/i);
  });

  it('rejects a statement with no valuation date', () => {
    expect(() =>
      parse(
        decryptable(
          'HDFC Mutual Fund',
          'Folio No: 12345678 / 90',
          'HDFC Flexi Cap Fund - Growth ISIN: INF179K01608',
          'Closing Unit Balance: 108.5726',
        ),
      ),
    ).toThrow(/no valuation date/i);
  });

  it('accepts the fixture it was always meant to accept', () => {
    expect(() => parse(CAMS_TEXT)).not.toThrow();
  });
});

/**
 * `as_of` decides whether a holding is written at all, and the writer drops
 * every holding when it is null. Requiring the header period to match made that
 * a single point of failure — the real upload came back with both statement
 * dates NULL.
 */
describe('valuation date and wrapped NAV lines', () => {
  const WRAPPED: PdfText = {
    pages: [
      [
        'CAMS - Computer Age Management Services',
        'HDFC Mutual Fund',
        'Folio No: 12345678 / 90',
        'HDFC Flexi Cap Fund - Growth ISIN: INF179K01608',
        'Opening Unit Balance: 0.000',
        '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 76.4526',
        'Closing Unit Balance: 76.4526',
        'NAV on 31-Mar-2024: INR 80.1234',
        'Market Value on 31-Mar-2024: INR 6,127.34',
      ].join('\n'),
    ],
  };

  it('reads a NAV printed on its own line after the closing balance', () => {
    const scheme = extractCams(WRAPPED).folios[0].schemes[0];
    expect(scheme.closingNav).toBeCloseTo(80.1234, 4);
    expect(scheme.closingUnits).toBeCloseTo(76.4526, 4);
  });

  it('falls back to the NAV date when the header period does not match', () => {
    expect(extractCams(WRAPPED).asOf).toBe('2024-03-31');
  });

  it('still prefers the header period when it is present', () => {
    expect(extractCams(CAMS_TEXT).asOf).toBe('2024-03-31');
  });

  it('does not leak ledger rows across a closed scheme block', () => {
    // Everything after the closing balance belongs to the next block, not this
    // one; without the closed-block guard these rows landed on the wrong scheme.
    const s = extractCams(WRAPPED).folios[0].schemes[0];
    expect(s.transactions).toHaveLength(1);
  });
});

/**
 * The detailed fixtures print one tidy line per element. A real CAMS/KFintech
 * statement does not: the ISIN sits under the scheme name rather than beside it,
 * the name carries the distributor ARN and the servicing RTA, and the folio line
 * continues into PAN and KYC columns. Each of those defeated the extractor
 * independently.
 */
describe('real-world detailed CAS layout', () => {
  const REAL: PdfText = {
    pages: [
      [
        'CAMS - Computer Age Management Services Pvt Ltd',
        'Consolidated Account Statement 01-Apr-2023 To 31-Mar-2024',
        'HDFC Mutual Fund',
        'Folio No: 12345678 / 90 PAN: ABCDE1234F KYC: OK PAN: OK',
        'HDFC Flexi Cap Fund - Growth Plan (Advisor: ARN-12345) Registrar : CAMS',
        'ISIN: INF179K01608',
        'Opening Unit Balance: 0.000',
        'Date Transaction Amount Units Price Unit Balance',
        '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 76.4526',
        'Closing Unit Balance: 76.4526',
        'NAV on 31-Mar-2024: INR 80.1234',
        'Market Value on 31-Mar-2024: INR 6,127.34',
      ].join('\n'),
    ],
  };

  const scheme = () => extractCams(REAL).folios[0].schemes[0];

  it('takes the scheme name from the line above a bare ISIN line', () => {
    expect(scheme().isin).toBe('INF179K01608');
    expect(scheme().rawName).toBe('HDFC Flexi Cap Fund - Growth Plan');
  });

  it('strips the advisor ARN and the servicing registrar from the name', () => {
    expect(scheme().rawName).not.toMatch(/ARN|Registrar|Advisor/i);
  });

  it('stops the folio number before the PAN and KYC columns', () => {
    expect(extractCams(REAL).folios[0].folioNo).toBe('12345678/90');
  });

  it('does not mistake the column header row for a transaction', () => {
    expect(scheme().transactions).toHaveLength(1);
  });

  it('still reads units and NAV across the wrapped closing block', () => {
    expect(scheme().closingUnits).toBeCloseTo(76.4526, 4);
    expect(scheme().closingNav).toBeCloseTo(80.1234, 4);
  });

  it('recovers the AMC even with no standalone AMC line', () => {
    const noAmcLine: PdfText = {
      pages: [
        [
          'CAMS - Computer Age Management Services',
          'Folio No: 55667788',
          'Nippon India Small Cap Fund - Growth ISIN: INF204KB14I2',
          'Opening Unit Balance: 0.000',
          '12-Jul-2023 Purchase 40,000.00 400.0000 100.0000 400.0000',
          'Closing Unit Balance: 400.0000 NAV on 31-Mar-2024: INR 120.5000',
        ].join('\n'),
      ],
    };
    expect(extractCams(noAmcLine).folios[0].amc).toBe('Nippon India Mutual Fund');
  });

  it('opens the folio when the AMC and folio share one line', () => {
    const sameLine: PdfText = {
      pages: [
        [
          'CAMS - Computer Age Management Services',
          'HDFC Mutual Fund Folio No: 44556677',
          'HDFC Flexi Cap Fund - Growth ISIN: INF179K01608',
          'Opening Unit Balance: 0.000',
          '10-Apr-2023 Purchase 5,000.00 100.0000 50.0000 100.0000',
          'Closing Unit Balance: 100.0000 NAV on 31-Mar-2024: INR 80.1234',
        ].join('\n'),
      ],
    };
    const s = extractCams(sameLine);
    expect(s.folios).toHaveLength(1);
    expect(s.folios[0]).toMatchObject({ folioNo: '44556677', amc: 'HDFC Mutual Fund' });
  });

  /**
   * `folios` is unique on (user_id, folio_no). The summary prints "32299490/68"
   * and a detailed statement "32299490 / 68"; without one spelling, uploading
   * both for the same folio creates two folios and double-counts the money.
   */
  it('spells a folio number the same way as the summary extractor', () => {
    expect(normaliseFolioNo('32299490 / 68')).toBe('32299490/68');
    expect(normaliseFolioNo('32299490/68')).toBe('32299490/68');
  });
});
