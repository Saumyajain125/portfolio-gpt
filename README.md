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

*Published after Phase 4. Targets: ≥ 95% numeric accuracy · ≥ 90% citation
precision · ≤ 2% hallucination rate · 100% refusal compliance · ≤ 8 s p95.*

## Architecture

![Component architecture](docs/media/media/5478191af8c6244c001baad5e3af7f4be807ecdc.png)

Next.js 15 · NestJS · PostgreSQL 16 + pgvector · BullMQ + Redis · S3 · Docker.
Full detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); complete product spec
in [docs/PRD.md](docs/PRD.md).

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
