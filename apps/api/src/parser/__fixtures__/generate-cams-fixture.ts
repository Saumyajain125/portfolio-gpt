import PDFDocument from 'pdfkit';
import { createWriteStream } from 'node:fs';

/**
 * Generate a synthetic, password-protected CAMS CAS PDF (the R-1 hand-verified
 * fixture). Entirely fictional data; ISINs match the seeded schemes so the
 * normaliser resolves them. Usage:
 *   npm run fixture:cams -- <outPath> <password>
 */
const OUT = process.argv[2] ?? 'cams-sample.pdf';
const PASSWORD = process.argv[3] ?? 'FIXTURE123';

const LINES: string[] = [
  'Consolidated Account Statement',
  'CAMS - Computer Age Management Services Pvt Ltd',
  'Statement Period: 01-Apr-2023 To 31-Mar-2024',
  '',
  'HDFC Mutual Fund',
  'Folio No: 12345678 / 90',
  'HDFC Flexi Cap Fund - Growth      ISIN: INF179K01608',
  'Opening Unit Balance: 0.000',
  '10-Apr-2023 SIP Purchase 5,000.00 76.4526 65.4012 76.4526',
  '10-May-2023 SIP Purchase 5,000.00 72.1200 69.3300 148.5726',
  '10-Jun-2023 SIP Purchase 5,000.00 70.0000 71.4300 218.5726',
  '15-Jan-2024 Redemption 3,000.00 40.0000 75.0000 178.5726',
  '20-Feb-2024 *** Stamp Duty *** 0.25',
  'Closing Unit Balance: 178.5726 NAV on 31-Mar-2024: INR 80.1234 Market Value on 31-Mar-2024: INR 14,309.32',
  '',
  'Axis Mutual Fund',
  'Folio No: 99001122',
  'Axis ELSS Tax Saver Fund - Growth      ISIN: INF846K01131',
  'Opening Unit Balance: 0.000',
  '05-Jun-2023 Purchase 25,000.00 500.0000 50.0000 500.0000',
  'Closing Unit Balance: 500.0000 NAV on 31-Mar-2024: INR 58.0000 Market Value on 31-Mar-2024: INR 29,000.00',
  '',
  'Nippon India Mutual Fund',
  'Folio No: 55667788',
  'Nippon India Small Cap Fund - Growth      ISIN: INF204KB14I2',
  'Opening Unit Balance: 0.000',
  '12-Jul-2023 Purchase 40,000.00 400.0000 100.0000 400.0000',
  '18-Dec-2023 SIP Purchase 10,000.00 90.0000 111.1111 490.0000',
  'Closing Unit Balance: 490.0000 NAV on 31-Mar-2024: INR 120.5000 Market Value on 31-Mar-2024: INR 59,045.00',
];

const doc = new PDFDocument({
  size: 'A4',
  margin: 40,
  userPassword: PASSWORD,
  ownerPassword: PASSWORD + '-owner',
  permissions: { printing: 'highResolution' },
});

doc.pipe(createWriteStream(OUT));
doc.font('Courier').fontSize(9);
for (const line of LINES) {
  doc.text(line || ' ');
}
doc.end();

doc.on('end', () => {
  // eslint-disable-next-line no-console
  console.log(`Wrote encrypted CAS fixture to ${OUT} (password: ${PASSWORD})`);
});
