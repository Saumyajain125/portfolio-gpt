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
5. **Analysis and suggestions yes; forecasts no.** The agent interprets its own
   tool output and answers "what should I do" directly — saying which option it
   would look at first, tied to a returned figure, with what would change the
   answer and the unknowns that bear on it (system prompt v4 rules 7–8, graded by
   the `advisory` eval cases). It never forecasts markets, indices, NAVs, or
   relative fund performance — nothing grounds that (rule 10, `refusal` cases).
   Forward figures come only from `project_scenario`, always with the assumed rate
   stated. What keeps this honest is tool-sourced figures and the forecast limit,
   not disclaimer volume: the adviser note is stated once where it is relevant
   (rule 11), never per turn. Persistent UI disclaimer stays.
6. **Planning is arithmetic on stated assumptions, elicited not assumed.** The
   agent asks what the user is saving towards, records it (`save_financial_profile`
   — the one write tool, scoped to the caller's own profile and goals), and
   reports the gap from `plan_goals`. Every planning figure is TypeScript
   (`planning/planning.ts`), every projection names its assumed return and
   inflation, and `missing` drives what to ask for rather than a default filling
   the hole. System prompt v4 rules 3-6.
7. **Money is `numeric`, never float.** Units scale 4, currency scale 2, NAV scale 4.
8. **Cut scope, never quality.** The evaluation harness and live deployment are
   never dropped. Anything not in PRD §7.1 requires deleting something else.

## Working docs

| Doc | Contents |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Full product spec (converted from the source .docx) |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, monorepo layout, architectural decisions |
| [docs/DATA-MODEL.md](docs/DATA-MODEL.md) | Full DDL for every table + indexing strategy |
| [docs/AGENT-TOOLS.md](docs/AGENT-TOOLS.md) | Tool specs, schemas, system prompt, loop guards |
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
- **Two documents are called "CAS"**, and the parser handles both by layout, not
  by registrar (`cas-parser.service.ts`). The *detailed* statement is folio →
  scheme → ledger blocks and yields transactions. The *Consolidated Account
  Summary* is a single holdings table (folio, ISIN, name, cost, units, NAV date,
  NAV, market value, RTA) with **no ledger at all** — it yields positions but no
  history, so XIRR and contribution questions have nothing to answer from. It
  also has no AMC column; the fund house is recovered from the scheme-name prefix
  against the brand list in `parser/amc.ts`, and is `Unknown` when unrecognised.
- **An extraction that finds nothing is a failure, not an empty success.**
  `assertExtracted` raises `ERR_FORMAT` rather than marking the document PARSED
  with zero holdings, and `getStatus` counts holdings *for that document* — both
  because the original bug was an upload reporting success while importing
  nothing. Use `npm run cas:layout -- <pdf>` to see which patterns a real
  statement misses; it prompts for the password and redacts its output.
- CAS passwords: masked in transit (browser encrypts to the API's RSA public key,
  `GET /api/crypto/public-key`; plaintext accepted as a curl/CI fallback); then
  in-memory for the job duration only — never logged, never persisted.
- PAN / folio numbers / emails are redacted from logs by interceptor.
- Currency rendering: INR, lakh/crore grouping, two decimals.
