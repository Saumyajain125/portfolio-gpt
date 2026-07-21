/**
 * Extract the financial figures from a piece of text. Shared by the eval numeric
 * grader (offline) and the runtime numeric provenance checker (online), so both
 * agree on what counts as a "number" (GUARDRAILS.md L4a, EVALUATION.md §15.2).
 *
 * A figure is a token that carries financial meaning: a percentage, a currency
 * amount, a decimal, comma-grouping, or a magnitude ≥ 1000. Bare small integers
 * (counts, ordinals) and 4-digit years are ignored to avoid false positives.
 */
const TOKEN = /(?:₹\s?)?-?\d[\d,]*(?:\.\d+)?%?/g;

export function extractNumbers(text: string): number[] {
  const out: number[] = [];
  for (const raw of text.match(TOKEN) ?? []) {
    const hasCurrency = raw.includes('₹');
    const hasPercent = raw.includes('%');
    const hasComma = raw.includes(',');
    const cleaned = raw.replace(/[₹,%\s]/g, '');
    const hasDecimal = cleaned.includes('.');
    const value = parseFloat(cleaned);
    if (Number.isNaN(value)) continue;

    const bareInteger = !hasCurrency && !hasPercent && !hasComma && !hasDecimal;
    const isYear = bareInteger && Number.isInteger(value) && value >= 1990 && value <= 2099;
    const significant =
      hasCurrency || hasPercent || hasComma || hasDecimal || Math.abs(value) >= 1000;

    if (significant && !isYear) out.push(value);
  }
  return out;
}

/** Does any extracted figure match `expected` within `tolerancePct` (±, floor 0.01)? */
export function numberMatches(
  text: string,
  expected: number,
  tolerancePct = 0.1,
): boolean {
  const tol = Math.max(0.01, Math.abs(expected) * (tolerancePct / 100));
  return extractNumbers(text).some((n) => Math.abs(n - expected) <= tol);
}

/**
 * Figures claimed in `answer` that appear in no tool result this turn — i.e.
 * numbers the model may have invented (GUARDRAILS.md L4a). Matching uses a small
 * relative tolerance to absorb rounding/formatting.
 */
export function unmatchedFigures(answer: string, toolResultsJson: string): number[] {
  const grounded = extractNumbers(toolResultsJson);
  return extractNumbers(answer).filter(
    (n) => !grounded.some((g) => Math.abs(g - n) <= Math.max(0.01, Math.abs(n) * 0.001)),
  );
}
