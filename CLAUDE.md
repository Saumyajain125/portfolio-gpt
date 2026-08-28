# PortfolioGPT

Agentic RAG system for conversational analysis of Indian mutual fund portfolios.
A user uploads a CAMS/KFintech Consolidated Account Statement (CAS) PDF; a
tool-calling LLM agent answers questions grounded in parsed structured data and
hybrid document retrieval, with an automated evaluation harness proving accuracy.

**Canonical spec:** [docs/PRD.md](docs/PRD.md) (v1.0, baselined). Requirement IDs
(FR-xx, NFR-xx, TOOL-xx, AD-xx) are stable — reference them in commits and issues.

## Stack

- **Monorepo:** NX — `apps/web` (Next.js 15), `apps/api` (NestJS), `libs/shared` (Zod schemas + shared types)
- **Data:** PostgreSQL 16 + pgvector (single store for relational + vector), TypeORM
- **Queue:** BullMQ on Redis (async CAS parsing, embedding jobs)
- **Storage:** S3 (raw PDFs, deleted after 24h)
- **Agent:** LangGraph (`@langchain/langgraph`) state machine over a LangChain
  `BaseChatModel`; tools dispatched through the project's own registry
- **LLM:** Claude via `ChatAnthropic` — direct Anthropic API or Amazon Bedrock
  (Mantle endpoint, injected with `createClient`), selected by `LLM_PROVIDER`;
  embeddings: text-embedding-3-small (1536d) or Bedrock Titan v2 (1024d), width
  set by `EMBEDDING_DIMENSIONS`
- **Streaming:** SSE (not websockets), Vercel AI SDK on the client

## Non-negotiable design rules

1. **The model never does arithmetic.** Every number shown to the user is computed
   in TypeScript by a tool and returned pre-rounded. (AD-3)
2. **Ownership scoping lives in the tool layer**, as a SQL predicate bound from the
   session — never from model-supplied arguments, never only in the prompt. (FR-13)
3. **Retrieval is a tool** (`search_documents`), not a pipeline stage. The model
   decides when to retrieve. (AD-4)
4. **The agent loop is a LangGraph `StateGraph`** (`agent/graph/agent.graph.ts`).
   The framework owns control flow only — **never the guards**. Arg validation and
   ownership scoping stay in `ToolRegistry.dispatch`, and the iteration cap (≤ 8)
   is enforced by the graph's own edges. Do **not** adopt LangGraph's prebuilt
   `ToolNode`: it executes tools straight from model-supplied arguments, which
   would put the scoping predicate inside the model's reach. (AD-24, superseding
   AD-1)
5. **No investment advice, ever.** Enforced in system prompt + refusal eval cases
   + persistent UI disclaimer.
6. **Money is `numeric`, never float.** Units scale 4, currency scale 2, NAV scale 4.
7. **Cut scope, never quality.** The evaluation harness and live deployment are
   never dropped. Anything not in PRD §7.1 requires deleting something else.

## Working docs

| Doc | Contents |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Full product spec (converted from the source .docx) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, monorepo layout, architectural decisions |
| [docs/DATA-MODEL.md](docs/DATA-MODEL.md) | Full DDL for every table + indexing strategy |
| [docs/AGENT-TOOLS.md](docs/AGENT-TOOLS.md) | Six tool specs, schemas, system prompt, loop guards |
| [docs/API-SPEC.md](docs/API-SPEC.md) | HTTP surface, SSE event contract, error codes |
| [docs/EVALUATION.md](docs/EVALUATION.md) | Golden dataset format, graders, metrics, CI gate |
| [docs/GUARDRAILS.md](docs/GUARDRAILS.md) | Four-layer guardrail policy + monitoring stack, with enforcement status |
| [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) | Phase-by-phase task checklist with exit criteria |
| [docs/AWS-BEDROCK.md](docs/AWS-BEDROCK.md) | Running on Claude via Amazon Bedrock: model access, IAM, credentials, embedding-dimension migration |
| [docs/AWS-DEPLOYMENT.md](docs/AWS-DEPLOYMENT.md) | Deployment runbook: RDS/ElastiCache/S3, secrets, ECS services, SSE-safe ALB settings, migrate + seed, verification |

## Conventions

- Commit messages reference requirement IDs where applicable (e.g. `FR-04: three-pass folio extraction`).
- Tool handlers are unit-tested without the model; the agent loop is tested against
  a stubbed provider with scripted tool-use responses.
- Secrets in `.env` (gitignored); `.env.example` documents every variable.
- CAS passwords: masked in transit (browser encrypts to the API's RSA public key,
  `GET /api/crypto/public-key`; plaintext accepted as a curl/CI fallback); then
  in-memory for the job duration only — never logged, never persisted.
- PAN / folio numbers / emails are redacted from logs by interceptor.
- Currency rendering: INR, lakh/crore grouping, two decimals.
