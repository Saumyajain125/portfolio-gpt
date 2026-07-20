/**
 * Parse an Indian-formatted number token: lakh/crore comma grouping
 * ("1,23,456.78"), optional parentheses or leading minus for negatives, and a
 * stray trailing "Cr"/"Dr" marker. Returns 0 for empty, NaN-safe.
 */
export function parseIndianNumber(raw: string): number {
  let s = raw.trim();
  if (!s) return 0;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith('-')) {
    negative = true;
    s = s.slice(1);
  }
  s = s.replace(/,/g, '').replace(/(cr|dr)$/i, '').trim();
  const n = Number(s);
  if (Number.isNaN(n)) return 0;
  return negative ? -n : n;
}

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

/** Parse "DD-Mon-YYYY" (CAMS/KFintech row date) to ISO yyyy-mm-dd, or null. */
export function parseCasDate(raw: string): string | null {
  const m = /^(\d{2})-([A-Za-z]{3})-(\d{4})$/.exec(raw.trim());
  if (!m) return null;
  const mm = MONTHS[m[2].toLowerCase()];
  if (!mm) return null;
  return `${m[3]}-${mm}-${m[1]}`;
}
