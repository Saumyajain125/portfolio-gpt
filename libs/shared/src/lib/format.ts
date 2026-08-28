/**
 * INR rendering (FR-33): lakh/crore comma grouping, ₹ symbol, two decimals. The
 * en-IN locale groups in the Indian style natively (₹2,08,323.40). Numbers are
 * already pre-rounded by the tools; this is presentation only.
 */
const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(value: number): string {
  return INR.format(value);
}

/** Compact form for headers: ₹2.08 L, ₹1.20 Cr. Falls back to full for < 1 lakh. */
export function formatINRCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `₹${(value / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `₹${(value / 1e5).toFixed(2)} L`;
  return formatINR(value);
}
