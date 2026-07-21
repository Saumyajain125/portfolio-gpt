# Implementation Plan

> Executable checklist for [PRD.md](PRD.md) §19. Fourteen working days, six
> phases, each with a hard exit criterion. Tick boxes as work lands; a phase that
> runs over drops features, never the eval harness or the deployment (§7 scope rule).
>
> Sequencing rationale (§19.2): the agent loop lands **before** retrieval — the
> project is demonstrable from the end of Phase 2 onward.
>
> Safety/monitoring work folds into these phases per its own build-order table in
> [GUARDRAILS.md](GUARDRAILS.md) (L2 in Phase 2, L3 in Phase 3, provenance + PII +
> refusal evals in Phase 4, rate limits in Phase 5).

## Phase 0 — Walking skeleton (Day 1)

**Exit criterion: a message typed in the browser streams a model response end to end.**

- [x] NX workspace: `apps/web` (Next.js 16), `apps/api` (NestJS 11), `libs/shared`
- [x] `docker-compose.yml`: postgres:16 + pgvector, redis, minio
- [x] TypeORM wired, initial migration from [DATA-MODEL.md](DATA-MODEL.md)
- [x] `.env.example` with every variable; secrets gitignored
- [x] Provider interface + Anthropic adapter (streaming, no tools yet) + stub
      provider for keyless dev (`LLM_PROVIDER=stub`)
- [x] `POST /api/chat` SSE transport → Next.js chat page renders tokens
- [x] `GET /api/health` with db/redis/s3/llm checks
- [x] Structured JSON logging (pino) + correlation id middleware

*Verified 20 Jul 2026: message typed in the browser streams end to end (stub
provider — flip `LLM_PROVIDER=anthropic` + key for real model).*

## Phase 1 — Ingestion (Days 2–4) · FR-01…FR-08

**Exit criterion: a real statement produces correct rows in holdings and transactions.**

- [x] `POST /api/documents`: multipart, ≤ 10 MB, MIME + magic-byte validation (FR-01)
- [x] 202 + documentId; job enqueued to `cas-parse` (FR-02)
- [x] S3 write (SSE-S3 on real S3; MinIO local); 24 h lifecycle rule pending deploy (FR-08)
- [x] Parse worker: decrypt (pdfjs) → detect registrar (FR-03) → three-pass extract
      (folios → schemes → transactions) (FR-04)
- [x] Scheme-name normalisation against `schemes` reference table (ISIN → alias →
      fuzzy Dice); reference table seeded with 10 demo schemes
- [x] Reconciliation: recomputed closing units vs stated balance, > 0.01 units
      → warning, surfaced not swallowed
- [x] Failure taxonomy wired: 6 ERR_* codes, retry only ERR_TIMEOUT / ERR_STORAGE,
      3× exponential backoff (FR-05, FR-06)
- [x] Single-transaction DB writes — never a half-loaded portfolio
- [x] Idempotent re-upload via file_hash + external_ref conflict targets (FR-07)
- [x] `GET /api/documents/:id` status polling; upload UI with progress + failure
      reasons (US-2)
- [x] **Risk control (R-1): time-boxed.** Built against a hand-verified synthetic
      encrypted CAMS fixture; real-statement layout hardening is a documented follow-up.

*Verified 20 Jul 2026: encrypted fixture uploads (202) → worker decrypts, detects
CAMS, extracts 3 folios / 3 holdings / 8 transactions, ISIN-normalises all schemes,
reconciles clean. Wrong password → FAILED/ERR_PASSWORD (no retry). Re-upload → 200,
no duplicate rows. 12 parser unit tests green.*

**Known follow-ups (real-statement hardening, out of R-1 time-box):**
- Extractor is tuned to a clean text layout; real CAMS/KFintech PDFs vary (multi-line
  scheme headers, page-break splits, differing column order) and will need iteration
  against a real sample.
- Upload UI verified at render + API level (in-app browser can't attach a file);
  the endpoints it calls are all verified via curl.

## Phase 2 — Tools & agent loop (Days 5–7) · FR-10…FR-17 — *the core*

**Exit criterion: "What is my XIRR on equity funds?" returns the correct figure.**

- [x] Zod schemas for all six tools in `libs/shared` ([AGENT-TOOLS.md](AGENT-TOOLS.md));
      JSON Schema via Zod v4 `z.toJSONSchema`
- [x] Tool registry + handlers: get_holdings, get_transactions (200-row cap +
      summary), calculate_xirr (Newton–Raphson + bisection fallback),
      get_asset_allocation, compare_funds, search_documents *stub*
- [x] Unit tests: XIRR verified against known values (exact 10%/-10%, pinned
      multi-flow); registry guards; agent loop. 27 tests green.
- [x] Orchestration loop with all four guards: arg validation → typed error as
      tool result (FR-12); userId scoping in tool layer (FR-13); iteration cap 8
      with forced final answer (FR-14); provider-exact message assembly (in adapter)
- [x] System prompt v1 (baseline in AGENT-TOOLS.md), refusal rule included (FR-17)
- [x] Tool trace persisted: messages (provider-format JSONB) + tool_calls rows (16.4)
- [x] Layer-2 guardrails ([GUARDRAILS.md](GUARDRAILS.md)): read-only registry boot
      assertion (`sideEffect` marker), scoping-violation tripwire + counter,
      `ToolContext` trace fields. (Langfuse/OTel deferred — needs a collector.)
- [x] SSE tool_start/tool_end events → collapsible trace panel in UI (FR-15)
- [x] Multi-turn context within a session, history trimmed at 10 turns (FR-18)
- [x] Decision Q-1 confirmed: Claude (AD-14). Keyless dev via a scripted stub
      provider that routes keywords to tools and echoes real results.

*Verified 20 Jul 2026 (stub provider, no key): uploaded fixture → asked "What is
my XIRR?" → loop calls calculate_xirr → returns `xirr_pct: 24.23` (matches an
independent computation of the fixture cashflows). Holdings/allocation/transactions
route correctly; "Should I sell?" refuses with **0 tool calls**; multi-turn persists
(14 messages / 3 tool_calls). Fixed a real multi-tenancy bug: external_ref now
includes user_id so two users uploading the same statement don't collide.*

**Live-model note:** the loop is wired for Claude but unverified against the real
model (no ANTHROPIC_API_KEY yet); the stub proves the loop mechanics + tools.

## Phase 3 — Retrieval (Days 8–10) · FR-20…FR-23

**Exit criterion: a factsheet question is answered with a correct, clickable citation.**

- [x] Corpus: 10 synthetic factsheets for the demo schemes in `corpus/` +
      `manifest.json` with real source URLs (synthetic stand-ins for public SIDs —
      realistic, fabricated, copyright-free; regen via `npm run corpus:build`)
- [x] Section-aware chunker: heading-bounded, target 500 / max 800 tokens,
      80 overlap, metadata (scheme_code, doc_type, page_no, section_title) (FR-20)
- [x] Embedding provider (OpenAI text-embedding-3-small; keyless feature-hashing
      embedder for dev/CI) + corpus indexer (`npm run seed:corpus`). *(Static
      corpus → seed step, not a per-upload queue; AD-18.)*
- [x] Hybrid search: single-round-trip SQL (vector top-20 + tsvector top-20,
      RRF k=60 → top-k) per PRD §13.3 (FR-21)
- [x] Holder-scheme filter unless scheme explicitly named (FR-22)
- [x] search_documents tool wired for real; retrieved chunks wrapped as
      `<untrusted_document>` with control-char/delimiter stripping (GUARDRAILS L3, §17.1)
- [x] Citation events over SSE → sources list with provenance (doc, page, chunk)
      in UI (FR-16, FR-23)

*Verified 20 Jul 2026 (keyless hashing embedder): indexed 10 docs → 54 chunks;
"expense ratio of my ELSS fund?" → search_documents → hybrid RRF ranks the Axis
ELSS Expense-Ratio chunk #1 (TER 1.55% / 0.79%), holder-filtered to the 3 held
schemes, chunks L3-wrapped, 5 citation events emitted with doc+page. 37 unit tests
green. Exit criterion met.*

**Notes:** (1) with OpenAI embeddings the vector side gets true semantics; the
hashing embedder is lexical-only but proves the pipeline keyless. (2) Citations
render in the UI only for a session that holds schemes — visible once demo mode
seeds a portfolio (Phase 5), or after an upload in that session.

## Phase 4 — Evaluation (Days 11–12) · G-1…G-3

**Exit criterion: a full run produces a scorecard and one measured before/after improvement.**

- [x] Frozen eval user (fixed UUID, separate from demo) + portfolio; `seed:eval`.
      Expected values computed from it (XIRR via the tested solver).
- [x] 30 golden cases in `eval/cases.yaml`: 12 numeric, 8 retrieval, 4 multi-hop,
      4 refusal, 2 empty-state
- [x] Four graders (numeric ±0.1%, retrieval citation-inclusion, refusal
      decline+redirect, faithfulness judge) + runner + `history.jsonl`
- [x] Faithfulness judge scaffolded on a different provider (Q-2); runs when
      `JUDGE_API_KEY` is set, else skipped
- [x] GitHub Actions workflow (`.github/workflows/eval.yml`): pgvector service,
      migrate + seed, run, gate (fail on numeric accuracy −5 pts)
- [x] L4 guardrails landed here: numeric provenance checker (in loop, shares
      `extractNumbers` with the grader) + streaming PII redactor. Unit-tested.
- [x] **Measured improvement:** numeric accuracy **66.7% → 83.3% → 91.7%** across
      a grader fix + routing improvements — trajectory in `eval/history.jsonl`.

*Verified 21 Jul 2026 (keyless: stub agent + hashing embedder): 30 cases run,
scorecard written. Numeric 91.7%, retrieval 100%, refusal 100%, tool-selection
83.3%, hallucination 0%. Remaining failures are model-dependent (multi-hop ×4,
scheme-scope XIRR, empty-state ×2). 41 unit tests green.*

**Runner note:** the harness boots the agent in-process via `@swc-node/register`
(esbuild/tsx doesn't emit the decorator metadata Nest DI needs; AD-20). **Live
model:** with `ANTHROPIC_API_KEY` the multi-hop/empty-state cases become gradable
and faithfulness turns on — no code change.

## Phase 5 — Ship (Days 13–14) · FR-30…FR-33

**Exit criterion: a stranger can use it from a public URL without signing up.**

- [ ] Demo mode: `POST /api/demo/seed`, one-click from landing state, all twelve
      reference queries (§6.2) return correct answers (FR-30)
- [ ] Per-IP + per-session rate limits live before the URL is public (Q-5)
- [ ] Prompt caching on system prompt + tool schemas; token ceiling per request (§16.3)
- [ ] Deploy: web → Vercel; api + worker + postgres + redis → Railway (Q-3 lean)
- [ ] S3 lifecycle + cleanup sweep verified in production
- [ ] Non-advice disclaimer in chat header + footer (FR-32); INR lakh/crore
      formatting pass (FR-33)
- [ ] README: architecture diagram, live scorecard, twelve example queries, Loom
      walkthrough link (FR-31, G-5)
- [ ] Resume bullets updated with measured numbers (Appendix C)

## Definition of done (§19.3)

All P0 FRs pass · eval green in CI ≥ 95% numeric accuracy · public URL + demo
mode work without signup · README carries diagram/scorecard/video · commit
history shows daily incremental work.

## Standing risk reminders

- **R-2 (model computes numbers):** every tool returns pre-rounded values; twelve
  numeric cases gate the build.
- **R-7 (scope creep):** anything not in PRD §7.1 requires deleting something else.
- **R-4 (interruptions):** the project is shippable from Day 7 — keep main
  deployable from Phase 2 onward.
