# Architecture

> Working companion to [PRD.md](PRD.md) §8–§9. The PRD is authoritative for *what*;
> this doc pins down *where things live* and records decisions as they are made.

## System at a glance

```
┌─────────────┐  SSE   ┌──────────────────────────────────────┐
│  Next.js 15 │◄───────│  NestJS API                          │
│  chat UI    │───────►│  ┌────────────┐  ┌────────────────┐  │
│  upload     │  HTTP  │  │ Agent      │─►│ Tool registry  │  │
│  demo mode  │        │  │ orchestr.  │  │ (6 tools, Zod) │  │
└─────────────┘        │  └─────┬──────┘  └───────┬────────┘  │
                       │        │ LLM API         │ SQL       │
                       └────────┼─────────────────┼───────────┘
                                ▼                 ▼
                       ┌────────────┐   ┌───────────────────┐
                       │ Claude API │   │ Postgres 16       │
                       └────────────┘   │  + pgvector       │◄─┐
                                        └───────────────────┘  │
        ┌──────────┐   ┌─────────────────────────────────────┐ │
        │ S3       │◄──│ BullMQ workers (Redis)              │─┘
        │ raw PDFs │   │  cas-parse · doc-embed              │
        └──────────┘   └─────────────────────────────────────┘
```

Figures: [three-layer overview](media/media/94d906f546ff80973b8ffce50490cffff15d3ba8.png) ·
[component architecture](media/media/5478191af8c6244c001baad5e3af7f4be807ecdc.png) ·
[ingestion sequence](media/media/c3fd323be1f3a6d94dd2b8d4a320001b105999b3.png) ·
[agent loop](media/media/e9b89dfed66eb528bbce0af2193c28b7f39b089d.png) ·
[retrieval flow](media/media/0331599879e23f028d79333ef9f4bd478a6fd696.png) ·
[ER model](media/media/61ca597e62dbbfefdae82a12bc58d1f50fe83000.png)

## Monorepo layout (NX)

```
portfolio-gpt/
├── apps/
│   ├── web/                     # Next.js 15 — chat UI, upload, demo mode
│   │   └── src/
│   │       ├── app/             # RSC routes; /api/* proxies where needed
│   │       ├── components/      # chat stream, tool-trace panel, citations
│   │       └── lib/             # SSE client, formatting (lakh/crore)
│   └── api/                     # NestJS
│       └── src/
│           ├── chat/            # POST /api/chat controller (SSE transport)
│           ├── agent/           # LangGraph orchestration
│           │   ├── graph/       # StateGraph: model + tools nodes, iteration cap
│           │   └── models/      # chat-model factory (anthropic/bedrock/stub),
│           │                    #   message persistence mapping
│           ├── tools/           # 6 tool definitions + registry
│           ├── retrieval/       # hybrid search service (used by TOOL-6)
│           ├── ingestion/       # upload controller, parse processor
│           │   └── parsers/     # cams.parser.ts, kfintech.parser.ts, reconcile.ts
│           ├── embedding/       # chunker + embed processor
│           ├── portfolio/       # holdings/transactions repos, XIRR math
│           ├── documents/       # document status, S3 client, cleanup job
│           └── common/          # logging interceptor (redaction), correlation id
├── libs/
│   └── shared/                  # Zod tool schemas, SSE event types, error codes
├── eval/                        # harness (Node script, not a Nest app)
│   ├── cases/                   # 30 golden YAML cases
│   ├── graders/                 # numeric, retrieval, faithfulness, refusal
│   └── run.ts                   # produces scorecard.json + history append
├── seed/                        # demo portfolio seed + frozen eval portfolio
├── corpus/                      # 10–15 scheme docs (SIDs, factsheets) + manifest
├── docker-compose.yml           # postgres+pgvector, redis, localstack (s3)
└── docs/
```

Shared types rule: tool input/output schemas and SSE event payloads are defined
once in `libs/shared` with Zod and imported by both apps — this is the reason NX
is here (Appendix B).

## Architectural decisions (from PRD §9.2, tracked)

| ID | Decision | Status |
|---|---|---|
| AD-1 | Hand-written agent loop, no framework | **Superseded by AD-24** |
| AD-2 | pgvector in primary Postgres, no separate vector DB | Accepted |
| AD-3 | All arithmetic in TypeScript; model never computes | Accepted |
| AD-4 | Retrieval exposed as a tool, not a pipeline stage | Accepted |
| AD-5 | Async ingestion via BullMQ | Accepted |
| AD-6 | SSE, not websockets | Accepted |
| AD-7 | Next.js 16 / NestJS 11 (current stable at build time) instead of the PRD's Next 15 — same App Router + DI surface, no design impact | Accepted |
| AD-8 | Stub LLM provider selected via `LLM_PROVIDER=stub` (also the fallback when no API key) so the skeleton, loop tests, and CI run keyless | Accepted |
| AD-9 | MinIO stands in for S3 locally (docker-compose); real S3 with lifecycle rules in deploy. SSE-S3 applied only against real S3 (MinIO has no KMS) | Accepted |
| AD-10 | Parse consumer runs inline in the API for dev (`RUN_WORKER_INLINE`); separate `worker.ts` entrypoint for prod. `webpack-node-externals` keeps node_modules unbundled (pdfjs/typeorm/bullmq are ESM/native) | Accepted |
| AD-11 | pdfjs (`legacy` ESM build, dynamic import) for password-protected PDF text extraction; parser consumes a `PdfText` port so extractors unit-test without a real PDF | Accepted |
| AD-12 | tsx scripts (migrate/seed/worker) pinned to `apps/api/tsconfig.app.json` via `TSX_TSCONFIG_PATH` so esbuild uses legacy decorators TypeORM needs | Accepted |
| AD-14 | **Q-1 resolved: Claude** is the agent provider (tool-use reliability), behind the swappable `AgentProvider` interface. Guard-4 message assembly (`assistantMessage`/`toolResultMessage`) lives in the adapter so the loop stays provider-agnostic | Accepted |
| AD-15 | Postgres `date` (OID 1082) parsed as a raw string, not a JS Date, so statement dates don't shift across the IST/UTC boundary (`config/pg-date.ts`) | Accepted |
| AD-16 | `external_ref` idempotency key includes `user_id` — it's globally unique, so two users uploading the same statement must not collide | Accepted |
| AD-17 | Embedding provider behind an interface (like the LLM provider): OpenAI `text-embedding-3-small`, Bedrock Titan, or a deterministic feature-hashing embedder for keyless dev/CI. Vector width is config (`EMBEDDING_DIMENSIONS`, default 1536) because Bedrock has no current-generation 1536-d model | Accepted |
| AD-18 | The corpus is static build-time content, so indexing is a **seed step** (`seed:corpus`) rather than the PRD's per-upload `doc-embed` queue — a queue adds retries/backpressure that static content doesn't need. Reusable `CorpusIndexer` service can be wrapped in a queue later if dynamic per-scheme embedding is added | Accepted |
| AD-20 | The eval harness runs the agent **in-process** via `@swc-node/register` (`.swcrc`), not tsx — esbuild doesn't emit the `design:paramtypes` metadata NestJS type-based DI needs, but SWC does. Gives the harness direct access to tool results for provenance/faithfulness without an HTTP round-trip | Accepted |
| AD-21 | Claude on **Amazon Bedrock** is a transport swap, not a second integration: both providers extend `AnthropicShapeProvider`, which owns stream normalisation and guard-4 message assembly, so the Bedrock path cannot drift from the direct-API behaviour the eval harness measures. Bedrock uses the Mantle (Messages-API) endpoint, not the legacy `bedrock-runtime` InvokeModel/Converse path, which is why the shapes are identical. See [AWS-BEDROCK.md](AWS-BEDROCK.md) | Accepted |
| AD-22 | Bedrock auth is SigV4 over the default AWS credential chain (task/instance role in deploy) — no long-lived provider secret in the app's config, unlike `ANTHROPIC_API_KEY`. Consequence: "is the LLM configured?" cannot be answered synchronously at boot, so `LLM_PROVIDER=bedrock` has no keyless fail-soft to the stub | Accepted |
| AD-24 | **Reverses AD-1.** The agent loop is a LangGraph `StateGraph` (`agent/graph/agent.graph.ts`) over a LangChain `BaseChatModel`, replacing the hand-written loop and the `AgentProvider` interface. The framework owns control flow *only*: arg validation and ownership scoping stay in `ToolRegistry.dispatch`, called with a session-bound `ctx`, and the iteration cap lives in the graph's edges. LangGraph's prebuilt `ToolNode` is deliberately not used — it executes tools from model-supplied arguments, which would move the FR-13 scoping predicate inside the model's reach. Trade-off accepted knowingly: the hand-written loop was the project's stated differentiator, and the framework also repairs truncated tool arguments into plausible-but-wrong values, so Guard 1's Zod schemas are now load-bearing in a way they were not before | Accepted |
| AD-25 | Bedrock keeps the Mantle (Messages API) endpoint under LangChain by injecting `AnthropicBedrockMantle` through `ChatAnthropic`'s `createClient` hook, rather than switching to `ChatBedrockConverse`. Converse would fork request/response shapes between the two providers, so the eval harness would no longer measure the same thing across them (AD-14) | Accepted |
| AD-26 | *(new decisions made during the build get logged here)* | — |

## Runtime notes

- **Two processes from one NestJS app**: API server and worker run as separate
  entrypoints (`main.ts` vs `worker.ts`) sharing modules, so Docker Compose runs
  `api`, `worker`, `web`, `postgres`, `redis`.
- **Agent graph**: a LangGraph `StateGraph` with a `model` node (streams tokens
  out through the PII redactor) and a `tools` node (dispatches via `ToolRegistry`
  with session-bound scoping), joined by a conditional edge. `LLM_PROVIDER` picks
  the chat model — direct Anthropic, Bedrock via the Mantle client, or a keyless
  stub. Messages persist as LangChain `StoredMessage` JSONB; rows written before
  AD-24 are in Anthropic block format and are converted on read.
- **Eval harness observes, never lives inside, the orchestrator** — it drives
  `/api/chat` (or the agent service directly with the frozen seed) and inspects
  persisted tool traces.
- **Local dev**: LocalStack (or MinIO) stands in for S3; real S3 in deploy only.
