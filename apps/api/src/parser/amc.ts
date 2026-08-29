/**
 * AMC brand names, longest first.
 *
 * The Consolidated Account Summary layout has no AMC column — it prints only
 * folio, ISIN, scheme name, and the registrar servicing the folio (which is the
 * RTA, not the fund house). SEBI scheme-naming requires the fund house name to
 * lead the scheme name, so the AMC is recoverable from a prefix match against a
 * known list. That is reference data, not inference: an unrecognised prefix
 * yields null and the folio is recorded as Unknown rather than guessed at.
 *
 * Ordered longest-first so "Nippon India" wins over a hypothetical "Nippon", and
 * matched on a word boundary so "HDFC" cannot match "HDFCX".
 */
const AMC_BRANDS: string[] = [
  'Aditya Birla Sun Life',
  'Baroda BNP Paribas',
  'Bajaj Finserv',
  'Canara Robeco',
  'Franklin Templeton',
  'ICICI Prudential',
  'Kotak Mahindra',
  'Mahindra Manulife',
  'Mirae Asset',
  'Motilal Oswal',
  'Nippon India',
  'Parag Parikh',
  'Shriram',
  'Sundaram',
  'Union',
  'WhiteOak Capital',
  '360 ONE',
  'Axis',
  'Bandhan',
  'DSP',
  'Edelweiss',
  'Franklin',
  'Groww',
  'Helios',
  'HDFC',
  'HSBC',
  'Invesco',
  'ITI',
  'JM Financial',
  'Kotak',
  'LIC',
  'Navi',
  'PGIM India',
  'PPFAS',
  'Quant',
  'Quantum',
  'Samco',
  'SBI',
  'Tata',
  'Taurus',
  'Trust',
  'UTI',
  'Zerodha',
].sort((a, b) => b.length - a.length);

const ESCAPED = AMC_BRANDS.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const BRAND_RE = new RegExp(`^\\s*(${ESCAPED.join('|')})\\b`, 'i');

/**
 * Fund house for a scheme name, in the canonical "<Brand> Mutual Fund" form the
 * rest of the system uses, or null when the name starts with something we don't
 * recognise.
 */
export function amcFromSchemeName(schemeName: string): string | null {
  const m = BRAND_RE.exec(schemeName);
  if (!m) return null;

  // Match on the canonical spelling from the list, not the statement's casing —
  // summary rows are inconsistent ("NIPPON INDIA ..." vs "Parag Parikh ...").
  const brand = AMC_BRANDS.find((b) => b.toLowerCase() === m[1].toLowerCase())!;
  return `${brand} Mutual Fund`;
}
