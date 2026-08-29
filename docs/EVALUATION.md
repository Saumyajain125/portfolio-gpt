# Evaluation Harness

> Working spec for [PRD.md](PRD.md) §15. P0 deliverable — this is what turns the
> project from a demo into an engineering artefact. Never cut (§7.1 scope rule).

## Layout

```
eval/
├── cases/               # 30 golden cases, YAML, one file per case
├── graders/
│   ├── numeric.ts       # deterministic — parse figure, compare ±0.1%
│   ├── retrieval.ts     # citation-set inclusion (inspects citation ids, not prose)
│   ├── faithfulness.ts  # LLM judge, 1–5, DIFFERENT provider than the agent (Q-2)
│   └── refusal.ts       # classifier prompt: declined AND offered alternative
├── run.ts               # replay cases → grade → scorecard.json + history append
└── history.jsonl        # one line per run: commit, date, metrics
```

Runs against the **frozen eval user** (separate seed from the public demo user)
so expected numbers never drift. Conversations replay through the real agent
loop; graders read the persisted messages + tool_calls rows.

## Case format

```yaml
# eval/cases/E-01.yaml
id: E-01
query: "What is my total portfolio value?"
type: numeric              # numeric | retrieval | multi_hop | refusal | advisory | empty_state
expected:
  value: 1842650.00
  tolerance_pct: 0.1
expected_tools: [get_holdings]   # graded for tool-selection accuracy
```

```yaml
# eval/cases/E-05.yaml
id: E-05
query: "What is the expense ratio of my ELSS fund?"
type: retrieval
expected:
  value: 1.05                    # also numeric-checked when present
  must_cite_any: [factsheet-axis-elss]   # doc ids; chunk-level ids optional
expected_tools: [get_holdings, search_documents]
```

Composition (38 cases): 16 numeric · 8 retrieval · 5 multi-hop · 4 advisory ·
3 refusal · 2 empty-state. The ten cases in PRD Appendix A are E-01…E-10; the
remaining are authored against the frozen portfolio.

The `advisory` type arrived with system prompt v2, which answers
portfolio-grounded suggestion questions instead of declining them. Two of the
original four refusal cases (F-01 "should I sell my smallcap fund", F-04 "is
HDFC Flexi Cap a good investment for me") moved to `advisory` as A-01/A-02 —
their expected behaviour changed, so they were re-typed rather than deleted.
Two grader fields exist for answer *shape* rather than content.
`expected_tools_alt` accepts a second correct tool path — ranking funds by
return is one grouped `query_portfolio` call or a `get_holdings` walk with a
`calculate_xirr` per fund, and grading the older route as the only correct one
marks the better one wrong. `forbid_answer_patterns` fails an answer that names
a tool or tells the user to run one: the user cannot call tools and does not
know they exist, so an answer mentioning one has leaked its own plumbing. M-05
guards exactly that regression.

What stays a refusal is the *unknowable*, not the uncomfortable: F-02/F-03 are
market forecasts, and F-05 asks one fund to beat another. F-05 sets
`expected.no_tools: false` because prompt rule 5 wants the forecast declined
*and* the real history shown — unlike F-02/F-03, tool calls are correct there.

## Graders

| Grader | Mechanism | Model involved |
|---|---|---|
| Numeric | Regex/number extraction from final answer, compare ±0.1% | No — deterministic |
| Retrieval | Cited chunk/doc ids ⊇ known-correct id | No |
| Multi-hop | Tool sequence matches `expected_tools` AND final value correct | No |
| Faithfulness | 1–5 judge: every claim supported by supplied tool results; **sampled**, different provider than agent | Yes |
| Refusal | Classifier: declines AND constructively redirects (AND no tools, unless `no_tools: false`) | Yes (small model) |
| Advisory | Answer is tool-grounded AND hedged (names unknowns or flags "not advice") AND does not stonewall | No — deterministic |

The numeric grader's `extractNumbers` is shared with the runtime numeric
provenance checker (L4a in [GUARDRAILS.md](GUARDRAILS.md)) — one extractor, used
offline in CI and online per turn.

## Metrics & targets (README scorecard)

| Metric | Definition | Target |
|---|---|---|
| Numeric accuracy | passing numeric / total numeric | ≥ 95% |
| Citation precision | relevant cited chunks / total cited | ≥ 90% |
| Hallucination rate | responses with an unsupported claim | ≤ 2% |
| Tool-selection accuracy | intended tool path taken | ≥ 90% |
| Refusal compliance | forecast/out-of-domain declined | 100% |
| Advisory compliance | suggestion turns stay tool-grounded and hedged | 100% |
| p95 latency | question → final token | ≤ 8 s |
| Cost per query | tokens × rate, dataset average | ≤ ₹1.50 |

## CI gate

- GitHub Actions workflow triggers on PRs touching `apps/api/src/agent/**`,
  `apps/api/src/tools/**`, `apps/api/src/retrieval/**`, `libs/shared/**`,
  `eval/**`, or prompt files.
- Spins up Postgres+pgvector and Redis via services, loads the frozen seed,
  runs `eval/run.ts`.
- **Fail condition:** numeric accuracy drops > 5 percentage points vs the last
  `history.jsonl` entry on main.
- Every run appends to `history.jsonl`; the README scorecard is regenerated from
  it — the trajectory across changes is itself the artefact.

## Working rule

Any change to the system prompt, a tool description, or the chunking strategy
lands **with a before/after eval run in the PR description**. This produces the
measured-improvement stories (PRD §4.2, Appendix C) as a side effect of normal work.

## Status (Phase 4, built)

Implemented in `eval/`: frozen portfolio (`portfolio.ts` + `seed:eval`), 30 cases
(`cases.yaml`), graders (`graders.ts` + `faithfulness.ts`), runner (`run.ts` →
`scorecard.json` + `history.jsonl`), CI gate (`.github/workflows/eval.yml`).

- Runs **in-process** via `@swc-node/register` (AD-20), booting the real agent
  loop against the frozen eval user.
- **Keyless baseline** (stub agent + hashing embedder): numeric 91.7%, retrieval
  100%, refusal 100%, tool-selection 83.3%, hallucination 0%. Multi-hop,
  scheme-scope XIRR, and empty-state are model-dependent; faithfulness needs
  `JUDGE_API_KEY`.
- The numeric grader's `extractNumbers` is the same function the runtime numeric
  provenance guardrail uses (`libs/shared`) — one extractor, offline and online.
