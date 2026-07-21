import { extractNumbers, unmatchedFigures } from 'shared';

/**
 * Numeric provenance check (GUARDRAILS.md L4a): every figure in the answer must
 * appear in some tool result from this turn, within rounding tolerance. An
 * unmatched figure means the model may have invented a number — the exact failure
 * this whole architecture exists to prevent (AD-3).
 *
 * Runs post-answer in the loop. It does NOT block the stream — a blocked answer
 * teaches you nothing; the value is the signal (log + count). Shares
 * `extractNumbers` with the eval numeric grader so offline and online agree.
 */
export interface ProvenanceReport {
  checked: number;
  unmatched: number[];
}

export function checkProvenance(answer: string, toolResults: string[]): ProvenanceReport {
  return {
    checked: extractNumbers(answer).length,
    unmatched: unmatchedFigures(answer, toolResults.join('\n')),
  };
}
