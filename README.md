# PortfolioGPT

**Upload your CAS. Ask anything about your portfolio. Get answers that cite their
sources and whose numbers were computed, not generated — with a published accuracy
scorecard proving it.**

An agentic RAG system for conversational analysis of Indian mutual fund
portfolios. Ingests password-protected CAMS / KFintech Consolidated Account
Statements, grounds a tool-calling LLM agent in the parsed data, retrieves scheme
documentation through hybrid search, and proves its answers with an automated
evaluation harness.

> 🚧 **In build** — targeting a 14-day v1.0. Live demo, Loom walkthrough, and the
> evaluation scorecard land here as they ship.

## Why this isn't a chat-with-PDF wrapper

1. **Tool-calling agent over deterministic functions.** Every number the user sees
   is computed in TypeScript against Postgres and handed back as a tool result.
   The model orchestrates and explains; it never performs arithmetic.
2. **Hybrid retrieval as a tool, not a pipeline stage.** pgvector HNSW + tsvector
   keyword search fused by reciprocal rank fusion, exposed as one tool among six —
   the model decides when documents are needed.
3. **An automated evaluation harness.** Thirty golden cases across numeric
   accuracy, citation precision, faithfulness, and refusal, executed in CI as a
   regression gate.

## Scorecard

Latest run of the 30-case golden dataset (`npm run eval`; gated in CI). The
metrics below are the **keyless baseline** — stub agent + deterministic hashing
embedder — so they measure the tool/retrieval/guardrail pipeline, not a model's
reasoning. Multi-hop chaining, scheme-scope routing, and date-filtered empty-state
need a live model (`ANTHROPIC_API_KEY`); faithfulness needs a judge key (`JUDGE_API_KEY`).

| Metric | Result | Target |
|---|---|---|
| Numeric accuracy | **91.7%** | ≥ 95% |
| Retrieval accuracy | **100%** | ≥ 90% |
| Refusal compliance | **100%** | 100% |
| Tool-selection accuracy | **83.3%** | ≥ 90% |
| Hallucination rate | **0%** | ≤ 2% |
| Multi-hop / empty-state | model-dependent | — |
| Faithfulness | needs judge key | — |

Numeric-accuracy trajectory across harness iterations: **66.7% → 83.3% → 91.7%**
(a grader fix and tool-routing improvements, each measured — see `eval/history.jsonl`).

## Architecture

![Component architecture](docs/media/media/5478191af8c6244c001baad5e3af7f4be807ecdc.png)

Next.js 15 · NestJS · PostgreSQL 16 + pgvector · BullMQ + Redis · S3 · Docker.
Full detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); complete product spec
in [docs/PRD.md](docs/PRD.md).

## Run it locally

Everything but the model call runs on your machine — Postgres + pgvector, Redis,
and MinIO in containers, Claude on Bedrock (or the direct Anthropic API) as the
only thing that leaves it. Copy `.env.example` to `.env` first; `LLM_PROVIDER=stub`
gives a keyless run.

**Stores in Docker, apps on the host** — the fast edit loop:

```bash
docker compose up -d
npm run migrate && npm run seed:all
npm run dev:api   # :3001
npm run dev:web   # :3002
```

**Everything in containers** — the shape a small deployment actually runs:

```bash
npm run docker:keys    # once — RSA keypair for CAS password masking
npm run docker:setup   # migrate + seed, in-container
npm run docker:up      # api :3001, web :3000
```

Set `WEB_PORT` / `API_PORT` if the host loop already owns those ports. The API
runs its parse worker in-process here; deployment splits the two.

## Documentation

| | |
|---|---|
| [Product requirements](docs/PRD.md) | Full baselined PRD — scope, personas, FRs, NFRs, risks |
| [Architecture](docs/ARCHITECTURE.md) | Components, monorepo layout, key decisions |
| [Data model](docs/DATA-MODEL.md) | Full DDL and invariants |
| [Agent & tools](docs/AGENT-TOOLS.md) | The orchestration loop, six tools, system prompt |
| [API spec](docs/API-SPEC.md) | HTTP surface, SSE contract, error taxonomy |
| [Evaluation](docs/EVALUATION.md) | Golden dataset, graders, CI gate |
| [Implementation plan](docs/IMPLEMENTATION-PLAN.md) | Phase checklist and exit criteria |

---

*PortfolioGPT is an analysis tool, not an investment adviser. It does not
recommend buying, selling, or holding any security.*
