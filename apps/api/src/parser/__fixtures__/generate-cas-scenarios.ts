import PDFDocument from 'pdfkit';
import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Generate a set of synthetic, password-protected CAS PDFs covering the cases
 * the single hand-verified fixture does not: a period statement that opens with
 * a non-zero balance, a KFintech statement that also names CAMS, one folio
 * holding two schemes with identical same-day rows, and a ledger that genuinely
 * disagrees with its stated closing balance.
 *
 * Entirely fictional. ISINs match the seeded schemes so the normaliser resolves
 * them. Usage:
 *   npx tsx apps/api/src/parser/__fixtures__/generate-cas-scenarios.ts <outDir>
 */

export const PASSWORD = 'SCENARIO123';

export interface Scenario {
  /** File stem, also the id used by the verification harness. */
  name: string;
  /** What this statement is meant to exercise. */
  intent: string;
  lines: string[];
}

export const SCENARIOS: Scenario[] = [
  {
    name: 'cams-period-opening',
    intent:
      'CAMS statement for a period, opening with units bought before it began. ' +
      'Reconciliation must apply the ledger to the opening balance, not to zero.',
    lines: [
      'Consolidated Account Statement',
      'CAMS - Computer Age Management Services Pvt Ltd',
      'Statement Period: 01-Apr-2023 To 31-Mar-2024',
      '',
      'HDFC Mutual Fund',
      'Folio No: 12345678 / 90',
      'HDFC Flexi Cap Fund - Growth      ISIN: INF179K01608',
      'Opening Unit Balance: 1,000.0000',
      '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 1,076.4526',
      '10-May-2023 SIP Purchase 5,000.00 72.1200 69.3300 1,148.5726',
      '15-Jan-2024 Redemption 3,000.00 40.0000 75.0000 1,108.5726',
      'Closing Unit Balance: 1,108.5726 NAV on 31-Mar-2024: INR 80.1234',
    ],
  },
  {
    name: 'kfintech-names-cams',
    intent:
      'KFintech statement whose boilerplate also spells out "Computer Age ' +
      'Management". Registrar detection must not be fooled into using the CAMS ' +
      'extractor.',
    lines: [
      'KFintech Consolidated Account Statement',
      'KFin Technologies Limited (formerly Karvy Fintech)',
      'Also serviced by Computer Age Management Services',
      'Statement Period: 01-Apr-2023 To 31-Mar-2024',
      '',
      'Axis Mutual Fund',
      'Folio Number: 99001122',
      'Axis ELSS Tax Saver Fund - Growth      ISIN: INF846K01131',
      'Opening Unit Balance: 0.000',
      '05-Jun-2023 Purchase 25,000.00 500.0000 50.0000 500.0000',
      'Closing Unit Balance: 500.0000 NAV on 31-Mar-2024: INR 58.0000',
    ],
  },
  {
    name: 'one-folio-two-schemes',
    intent:
      'One folio holding two schemes with an identical same-day SIP row ' +
      '(same date, type, amount and units). Both must persist — the pair used ' +
      'to collide on external_ref and one was silently dropped.',
    lines: [
      'Consolidated Account Statement',
      'CAMS - Computer Age Management Services Pvt Ltd',
      'Statement Period: 01-Apr-2023 To 31-Mar-2024',
      '',
      'HDFC Mutual Fund',
      'Folio No: 44556677',
      'HDFC Flexi Cap Fund - Growth      ISIN: INF179K01608',
      'Opening Unit Balance: 0.000',
      '10-Apr-2023 SIP Purchase 5,000.00 100.0000 50.0000 100.0000',
      'Closing Unit Balance: 100.0000 NAV on 31-Mar-2024: INR 80.1234',
      'HDFC Mid Cap Opportunities Fund - Growth      ISIN: INF179K01BE2',
      'Opening Unit Balance: 0.000',
      '10-Apr-2023 SIP Purchase 5,000.00 100.0000 50.0000 100.0000',
      'Closing Unit Balance: 100.0000 NAV on 31-Mar-2024: INR 95.0000',
    ],
  },
  {
    name: 'cams-real-layout',
    intent:
      'Detailed CAMS statement in the shape a real one extracts to: ISIN on its ' +
      'own line under the scheme name, advisor ARN and servicing registrar on ' +
      'the name line, folio line continuing into PAN/KYC columns, a ledger ' +
      'column header, and the closing balance wrapped away from its NAV line.',
    lines: [
      'Consolidated Account Statement',
      'CAMS - Computer Age Management Services Pvt Ltd',
      'Statement Period: 01-Apr-2023 To 31-Mar-2024',
      '',
      'HDFC Mutual Fund',
      'Folio No: 12345678 / 90 PAN: ABCDE1234F KYC: OK PAN: OK',
      'HDFC Flexi Cap Fund - Growth Plan (Advisor: ARN-12345) Registrar : CAMS',
      'ISIN: INF179K01608',
      'Opening Unit Balance: 1,000.0000',
      'Date Transaction Amount Units Price Unit Balance',
      '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 1,076.4526',
      '15-Jan-2024 Redemption 3,000.00 40.0000 75.0000 1,036.4526',
      'Closing Unit Balance: 1,036.4526',
      'NAV on 31-Mar-2024: INR 80.1234',
      'Market Value on 31-Mar-2024: INR 83,043.42',
    ],
  },
  {
    name: 'reconcile-mismatch',
    intent:
      'Ledger that genuinely disagrees with the stated closing balance. Must ' +
      'raise ERR_RECONCILE rather than accept the numbers silently.',
    lines: [
      'Consolidated Account Statement',
      'CAMS - Computer Age Management Services Pvt Ltd',
      'Statement Period: 01-Apr-2023 To 31-Mar-2024',
      '',
      'Mirae Asset Mutual Fund',
      'Folio No: 33445566',
      'Mirae Asset Large Cap Fund - Growth      ISIN: INF769K01AX2',
      'Opening Unit Balance: 0.000',
      '01-Jul-2023 Purchase 10,000.00 100.0000 100.0000 100.0000',
      'Closing Unit Balance: 250.0000 NAV on 31-Mar-2024: INR 110.0000',
    ],
  },
  {
    name: 'mixed-txn-types',
    intent:
      'Switch in/out, dividend reinvestment and payout, stamp duty and STT. ' +
      'Unit-moving and cash-moving rows must be signed independently.',
    lines: [
      'Consolidated Account Statement',
      'CAMS - Computer Age Management Services Pvt Ltd',
      'Statement Period: 01-Apr-2023 To 31-Mar-2024',
      '',
      'Nippon India Mutual Fund',
      'Folio No: 55667788',
      'Nippon India Small Cap Fund - Growth      ISIN: INF204KB14I2',
      'Opening Unit Balance: 0.000',
      '12-Jul-2023 Purchase 40,000.00 400.0000 100.0000 400.0000',
      '20-Aug-2023 Switch In 10,000.00 80.0000 125.0000 480.0000',
      '25-Sep-2023 Switch Out 5,000.00 40.0000 125.0000 440.0000',
      '10-Oct-2023 IDCW Reinvestment 1,200.00 10.0000 120.0000 450.0000',
      '15-Nov-2023 IDCW Payout 800.00',
      '20-Feb-2024 *** Stamp Duty *** 0.25',
      '21-Feb-2024 *** STT Paid *** 12.50',
      'Closing Unit Balance: 450.0000 NAV on 31-Mar-2024: INR 120.5000',
    ],
  },
];

function write(outDir: string, s: Scenario): Promise<string> {
  const path = join(outDir, `${s.name}.pdf`);
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      userPassword: PASSWORD,
      ownerPassword: `${PASSWORD}-owner`,
      permissions: { printing: 'highResolution' },
    });
    const out = createWriteStream(path);
    out.on('finish', () => resolve(path));
    out.on('error', reject);
    doc.pipe(out);
    doc.font('Courier').fontSize(9);
    for (const line of s.lines) doc.text(line || ' ');
    doc.end();
  });
}

export async function generateAll(outDir: string): Promise<string[]> {
  mkdirSync(outDir, { recursive: true });
  return Promise.all(SCENARIOS.map((s) => write(outDir, s)));
}

if (require.main === module) {
  const outDir = process.argv[2] ?? 'cas-scenarios';
  generateAll(outDir).then((paths) => {
    // eslint-disable-next-line no-console
    console.log(`Wrote ${paths.length} CAS scenarios to ${outDir} (password: ${PASSWORD})`);
  });
}
