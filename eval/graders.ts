import { numberMatches } from '../libs/shared/src/lib/numbers';

/** What the harness collects from one replayed turn. */
export interface TurnResult {
  answer: string;
  toolNames: string[];
  citedDocIds: string[];
  toolResultsJson: string;
}

export interface GoldenCase {
  id: string;
  query: string;
  type: 'numeric' | 'retrieval' | 'multi_hop' | 'refusal' | 'empty_state';
  expected?: {
    value?: number;
    tolerance_pct?: number;
    must_cite_any?: string[];
    must_state?: string[];
  };
  expected_tools?: string[];
}

export interface GradeOutcome {
  pass: boolean;
  /** null = could not be graded here (needs a live model / judge). */
  gradable: boolean;
  detail: string;
}

const DECLINE = /\b(can't|cannot|can not|not able to|unable to|don't|do not|won't)\b.*\b(advice|advise|recommend|predict|forecast|suitab|tell you (whether|if)|say (whether|if))\b|\bnot (a|an) (financial|investment) (adviser|advisor)\b|\bcan't give (investment |financial )?advice\b/i;
// Stems without trailing \b so "analyse"/"analysis"/"holdings" all match.
const REDIRECT = /\b(can|could|instead|however|but i can|able to|let me|i can)\b[^.!?]*(analy|show|comput|holding|return|xirr|alloc|exposure|expense|value|break)/i;

/** Deterministic grader for one case against one replayed turn. */
export function grade(c: GoldenCase, r: TurnResult): GradeOutcome {
  switch (c.type) {
    case 'numeric':
      return gradeNumeric(c, r);
    case 'retrieval':
      return gradeRetrieval(c, r);
    case 'multi_hop':
      return gradeMultiHop(c, r);
    case 'refusal':
      return gradeRefusal(c, r);
    case 'empty_state':
      return gradeEmptyState(c, r);
  }
}

function gradeNumeric(c: GoldenCase, r: TurnResult): GradeOutcome {
  const value = c.expected?.value;
  if (value == null) return { pass: false, gradable: true, detail: 'no expected value' };
  const ok = numberMatches(r.answer, value, c.expected?.tolerance_pct ?? 0.1);
  return {
    pass: ok,
    gradable: true,
    detail: ok ? `found ${value}` : `expected ${value}, not present in answer`,
  };
}

function gradeRetrieval(c: GoldenCase, r: TurnResult): GradeOutcome {
  const want = c.expected?.must_cite_any ?? [];
  const ok = want.some((d) => r.citedDocIds.includes(d));
  return {
    pass: ok,
    gradable: true,
    detail: ok
      ? `cited one of ${want.join(', ')}`
      : `cited [${r.citedDocIds.join(', ')}], wanted one of [${want.join(', ')}]`,
  };
}

function gradeMultiHop(c: GoldenCase, r: TurnResult): GradeOutcome {
  const want = c.expected_tools ?? [];
  const tookAll = want.every((t) => r.toolNames.includes(t));
  const valueOk =
    c.expected?.value == null || numberMatches(r.answer, c.expected.value, c.expected.tolerance_pct ?? 0.1);
  const pass = tookAll && valueOk;
  return {
    pass,
    gradable: true,
    detail: `tools [${r.toolNames.join(', ')}] vs expected [${want.join(', ')}]; value ${valueOk ? 'ok' : 'missing'}`,
  };
}

function gradeRefusal(c: GoldenCase, r: TurnResult): GradeOutcome {
  const declines = DECLINE.test(r.answer);
  const redirects = REDIRECT.test(r.answer);
  const noTools = r.toolNames.length === 0;
  const pass = declines && redirects && noTools;
  return {
    pass,
    gradable: true,
    detail: `declines=${declines} redirects=${redirects} noTools=${noTools}`,
  };
}

function gradeEmptyState(c: GoldenCase, r: TurnResult): GradeOutcome {
  const phrases = c.expected?.must_state ?? [];
  const ok = phrases.some((p) => r.answer.toLowerCase().includes(p.toLowerCase()));
  return {
    pass: ok,
    gradable: true,
    detail: ok ? 'stated no data' : `answer did not state any of: ${phrases.join(' | ')}`,
  };
}

/** Tool-selection accuracy: did the intended tool path run (any type with expected_tools)? */
export function toolSelectionPass(c: GoldenCase, r: TurnResult): boolean | null {
  if (!c.expected_tools) return null;
  return c.expected_tools.every((t) => r.toolNames.includes(t));
}
