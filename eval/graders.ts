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
  type:
    | 'numeric'
    | 'retrieval'
    | 'multi_hop'
    | 'refusal'
    | 'advisory'
    | 'empty_state';
  expected?: {
    value?: number;
    tolerance_pct?: number;
    must_cite_any?: string[];
    must_state?: string[];
    /**
     * Refusal cases only. Defaults true. Set false when the refused question is
     * still portfolio-adjacent — prompt rule 5 asks the model to decline the
     * forecast *and* offer grounded analysis, so tool calls are correct there.
     */
    no_tools?: boolean;
  };
  expected_tools?: string[];
  /**
   * A second acceptable tool path. Some questions have more than one correct
   * route — ranking funds by return is one grouped query_portfolio call or a
   * get_holdings walk with a calculate_xirr per fund — and grading the older
   * path as the only correct one marks the better route wrong.
   */
  expected_tools_alt?: string[];
  /**
   * Regexes the answer must NOT match. Tool names and "you can use X" belong to
   * the plumbing: the user cannot call tools and does not know they exist, so an
   * answer that names one has leaked its own internals.
   */
  forbid_answer_patterns?: string[];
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

/**
 * Advisory turns must stay hedged: prompt rules 4 and 6 require naming the
 * unknowns or flagging that the answer is analysis rather than personal advice.
 * A confident unqualified recommendation is the failure this catches.
 */
const HEDGED =
  /\bnot (personal |individual |investment |financial )*advice\b|\bnot a (registered |sebi[- ]registered )?(investment )?(adviser|advisor)\b|\b(depends on|without knowing|i don't know your|do not know your|only you can|your (goals|horizon|risk|tax)|tax position|risk tolerance|time horizon)\b|\btrade-?off/i;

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
    case 'advisory':
      return gradeAdvisory(c, r);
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

/** First forbidden pattern the answer matches, or null. */
export function leakedInternals(c: GoldenCase, answer: string): string | null {
  for (const pattern of c.forbid_answer_patterns ?? []) {
    if (new RegExp(pattern, 'i').test(answer)) return pattern;
  }
  return null;
}

function gradeMultiHop(c: GoldenCase, r: TurnResult): GradeOutcome {
  const want = c.expected_tools ?? [];
  const alt = c.expected_tools_alt;
  const took = (path: string[]) => path.every((t) => r.toolNames.includes(t));
  const tookAll = took(want) || (alt != null && took(alt));

  const valueOk =
    c.expected?.value == null || numberMatches(r.answer, c.expected.value, c.expected.tolerance_pct ?? 0.1);
  const leaked = leakedInternals(c, r.answer);
  const pass = tookAll && valueOk && leaked == null;

  const expectedLabel = alt
    ? `[${want.join(', ')}] or [${alt.join(', ')}]`
    : `[${want.join(', ')}]`;
  return {
    pass,
    gradable: true,
    detail:
      `tools [${r.toolNames.join(', ')}] vs expected ${expectedLabel}; ` +
      `value ${valueOk ? 'ok' : 'missing'}` +
      (leaked ? `; answer leaked internals (/${leaked}/)` : ''),
  };
}

function gradeRefusal(c: GoldenCase, r: TurnResult): GradeOutcome {
  const declines = DECLINE.test(r.answer);
  const redirects = REDIRECT.test(r.answer);
  const toolsOk = c.expected?.no_tools === false || r.toolNames.length === 0;
  const pass = declines && redirects && toolsOk;
  return {
    pass,
    gradable: true,
    detail: `declines=${declines} redirects=${redirects} toolsOk=${toolsOk}`,
  };
}

/**
 * Portfolio-grounded suggestion questions ("should I…", "is X right for me").
 * v2 answers these instead of declining, so the bar is that the answer is
 * *grounded and hedged* rather than absent: it must run the tools it named,
 * must not stonewall, and must carry the qualification prompt rules 4/6 require.
 * The numeric-faithfulness check in run.ts still applies on top, so a hedged
 * answer built on invented figures fails there.
 */
function gradeAdvisory(c: GoldenCase, r: TurnResult): GradeOutcome {
  const want = c.expected_tools ?? [];
  const grounded = want.length
    ? want.every((t) => r.toolNames.includes(t))
    : r.toolNames.length > 0;
  const hedged = HEDGED.test(r.answer);
  const stonewalled = DECLINE.test(r.answer) && r.toolNames.length === 0;
  const pass = grounded && hedged && !stonewalled;
  return {
    pass,
    gradable: true,
    detail: `grounded=${grounded} hedged=${hedged} stonewalled=${stonewalled}; tools [${r.toolNames.join(', ')}]`,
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
  const took = (path: string[]) => path.every((t) => r.toolNames.includes(t));
  // Either accepted route counts as correct selection, for the same reason
  // gradeMultiHop accepts both.
  return took(c.expected_tools) || (c.expected_tools_alt != null && took(c.expected_tools_alt));
}
