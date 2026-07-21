import type { TurnResult } from './graders';

/**
 * Faithfulness judge (EVALUATION.md §15.2): a second model scores 1–5 whether
 * every claim in the answer is supported by the supplied tool results. Sampled,
 * and — per open question Q-2 — run on a DIFFERENT provider than the agent so the
 * agent isn't grading itself.
 *
 * Requires JUDGE_API_KEY (+ JUDGE_MODEL). When absent, returns `null` (skipped) so
 * the harness still produces a scorecard for the deterministic dimensions. A real
 * key turns this on with no other change.
 */
export interface FaithfulnessScore {
  score: number; // 1–5
  supported: boolean; // score >= 4
}

export async function judgeFaithfulness(
  question: string,
  r: TurnResult,
): Promise<FaithfulnessScore | null> {
  const apiKey = process.env.JUDGE_API_KEY;
  if (!apiKey) return null; // no judge configured — skipped

  const model = process.env.JUDGE_MODEL ?? 'claude-haiku-4-5-20251001';
  const prompt =
    `You are grading whether an assistant's answer is fully supported by the tool ` +
    `results it was given. Reply with only a single digit 1-5 (5 = every claim is ` +
    `supported, 1 = clearly fabricated).\n\n` +
    `QUESTION: ${question}\n\nTOOL RESULTS: ${r.toolResultsJson}\n\nANSWER: ${r.answer}\n\nSCORE:`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { content: { text: string }[] };
  const digit = parseInt(json.content?.[0]?.text?.match(/[1-5]/)?.[0] ?? '', 10);
  if (Number.isNaN(digit)) return null;
  return { score: digit, supported: digit >= 4 };
}
