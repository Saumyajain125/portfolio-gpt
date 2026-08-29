# API Specification

> Working contract for [PRD.md](PRD.md) §18. Event/DTO types live in `libs/shared`
> and are imported by both apps — this doc and those types must not drift.

## HTTP surface

| Method | Path | Purpose | Success |
|---|---|---|---|
| POST | `/api/documents` | Upload CAS PDF + password (multipart) | `202 { documentId, status: 'QUEUED' }` in < 500 ms |
| GET | `/api/documents/:id` | Poll parse status (client polls every 2 s) | `200 { status, registrar?, holdingsCount?, warnings[], errorCode? }` |
| DELETE | `/api/documents/:id` | Remove statement + derived data (cascade) | `204` |
| POST | `/api/chat` | Ask a question | `text/event-stream` (below) |
| GET | `/api/conversations/:id` | Replay conversation with tool trace | `200 { messages[], toolCalls[] }` |
| GET | `/api/portfolio/summary` | Non-agentic dashboard header | `200 { totalValue, schemeCount, asOf }` |
| GET | `/api/portfolio/holdings` | Non-agentic positions list for the sidebar | `200 { asOf, totalValue, holdings[] }` |
| POST | `/api/demo/seed` | Load synthetic demo portfolio into session | `201 { userId }` |
| GET | `/api/health` | Dependency status, always `200` — for humans and dashboards | `200 { db, redis, s3, llm, llmProvider }` |
| GET | `/api/health/ready` | Readiness for a load-balancer health check | `200 { status: "ready", db }` / `503 { status: "not_ready", db }` |

Only Postgres gates readiness. Redis, S3 and the model provider are excluded on
purpose: a task with Redis down still answers chat (only uploads fail), and
failing readiness on a shared dependency deregisters *every* task at once,
turning a partial outage into a total one. Both probes are bounded at 2s so a
stalled dependency reads as down rather than hanging the endpoint.

### POST /api/documents
- Multipart: `file` (PDF, ≤ 10 MB — MIME **and** magic bytes checked), `password` (string).
- Password goes straight into the BullMQ job payload (Redis) and worker memory;
  never logged, never persisted to Postgres. Job payload is removed on completion.
- Duplicate `file_hash` for the same user → `200` with the existing documentId
  (idempotent re-upload, FR-07).
- Errors: `413` too large, `415` not a PDF, `429` rate-limited.

### GET /api/portfolio/holdings
- Positions at the latest statement date, one row per scheme (units summed across
  folios), ordered by value descending. User-scoped by the same session predicate
  as the tool layer (FR-13).
- `holdings[]`: `{ schemeCode, name, amc, category, units, nav, currentValue }`.
  Folio numbers are deliberately omitted — the client never needs them.
- Non-agentic read for the sidebar; the agent uses `get_holdings` (TOOL-1) instead.

### POST /api/chat
- Body: `{ conversationId?, message: string }` — new conversation created when omitted.
- Session identifies the user (demo cookie in v1). Rate limits: per-session query
  cap (demo), per-IP limit, hard token ceiling per request.

## SSE event contract

Event names and payloads (PRD §18.2, normative):

```
event: token      data: { "text": "Your XIRR across equity" }
event: tool_start data: { "id": "t1", "name": "calculate_xirr",
                          "args": { "scope": "category", "category": "equity" } }
event: tool_end   data: { "id": "t1", "ms": 84, "ok": true }
event: citation   data: { "docId": "sid-hdfc-flexi", "page": 12, "chunkId": "c_8f2" }
event: done       data: { "iterations": 2, "inputTokens": 4120,
                          "outputTokens": 260, "ms": 3180 }
event: error      data: { "code": "PROVIDER_TIMEOUT", "retryable": true }
```

Client rendering: `token` → answer body · `tool_start/tool_end` → collapsible
trace panel (collapsed by default, Q-6) · `citation` → inline reference markers ·
`error` mid-stream → message marked incomplete in the UI (never a silent partial
answer).

## Error codes

### Parse failures (`documents.errorCode`, PRD §11.2)

| Code | Retried | User-facing message |
|---|---|---|
| `ERR_PASSWORD` | No | That password didn't open the statement. Try the one on your CAS email. |
| `ERR_FORMAT` | No | This looks like a statement we don't support yet (CAMS and KFintech only). |
| `ERR_ENCRYPTED` | No | This PDF uses encryption we can't open. |
| `ERR_RECONCILE` | No (warning) | Parsed with warnings — some balances didn't reconcile. Review before trusting totals. |
| `ERR_TIMEOUT` | 3× backoff | Taking longer than expected — retrying. |
| `ERR_STORAGE` | 3× backoff | Temporary storage issue — retrying. |

### Chat stream errors

| Code | Retryable | Raised for |
|---|---|---|
| `PROVIDER_TIMEOUT` | yes | 408, socket timeouts, connection resets |
| `PROVIDER_ERROR` | yes | 5xx, and anything with no recognisable status |
| `PROVIDER_CONFIG` | **no** | 401/403 (bad or wrong-type key), 404 (model absent or not entitled), malformed 400 |
| `RATE_LIMITED` | no (client shows cap message) | 429 |
| `CONTEXT_OVERFLOW` | no (history trimmed; should not occur) | 400 naming context length |

`retryable` is classified from the provider's status, not assumed. `PROVIDER_CONFIG`
exists because the most common real-world failure — a key of the wrong type, or a
Bedrock model the account has not been granted — is permanent, and Bedrock reports
it as a 404 `not_found_error` that reads transient. Telling the user to retry that
sends them in circles.

## Cross-cutting

- All requests carry/receive a correlation id (`x-request-id`), spanning request →
  agent loop → tool calls → provider calls in structured JSON logs.
- Logging interceptor redacts PAN, folio numbers, emails; tool args logged with
  value fields masked.
- Raw PDFs deleted from S3 24 h after parse (lifecycle rule + scheduled sweep, FR-08).
