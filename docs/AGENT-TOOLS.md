# Agent & Tool Layer

> Working spec for [PRD.md](PRD.md) §12. This is the core of the system.

## The loop

```
user message
  └─► assemble context (system prompt + history ≤ 10 turns + tools)
        └─► provider.stream()
              ├─ text tokens ──────────────► SSE `token` events
              └─ tool_use block
                    ├─ [Guard 1] Zod-validate args
                    │     └─ invalid → typed error returned AS TOOL RESULT
                    │        (model self-corrects; never a 500)
                    ├─ [Guard 2] ownership scope: ctx.userId injected by the
                    │     tool layer from the session — model args can never
                    │     widen scope; violation → logged + denied
                    ├─ execute handler (SQL / TS math) ─► SSE tool_start/tool_end
                    ├─ append tool result in provider's EXACT expected shape
                    └─ [Guard 3] iteration count < 8 ? loop : force final
                          answer from facts gathered so far
  └─► persist message + tool_calls rows ─► SSE `done`
```

Guard 4 is structural: every tool result is appended to the message array in the
provider's exact expected shape (tool_use_id pairing) — where most hand-rolled
loops break.

## Tool inventory (TOOL-1 … TOOL-6)

All schemas live in `libs/shared` as Zod, converted to JSON Schema for the
provider. Every handler receives `(args, ctx)` where `ctx.userId` comes from the
session. **Every returned number is pre-computed and pre-rounded — descriptions
must say so.**

### TOOL-1 `get_holdings` — the default entry point
- **Args:** `category?`, `amc?`, `as_of?` (all optional filters)
- **Returns:** `{ as_of, holdings: [{ scheme_code, name, amc, category, folio_no, units, nav, current_value }], total_value }`
- **Description must route:** "current positions and values. For history use
  get_transactions; for returns use calculate_xirr."

### TOOL-2 `get_transactions`
- **Args:** `scheme_code?`, `from?`, `to?`, `txn_type?`
- **Returns:** ledger rows, **paginated at 200** with a summary line
  (`{ rows, total_count, truncated, sum_invested, sum_redeemed }`) per Q-4.

### TOOL-3 `calculate_xirr`
- **Args:** `scope: 'portfolio' | 'category' | 'scheme'`, `scheme_code?`, `category?`, `from?`, `to?`
- **Returns:** `{ xirr_pct, cashflow_count, from, to }`
- Newton–Raphson in TypeScript (bisection fallback when NR diverges).
  Terminal flow = current value at `as_of`. Never model-computed.

### TOOL-4 `get_asset_allocation`
- **Args:** `group_by: 'category' | 'amc' | 'market_cap'`, `as_of?`
- **Returns:** `{ as_of, total_value, buckets: [{ label, value, pct }] }` —
  pcts computed and rounded server-side. (Reference impl in PRD §12.3.)

### TOOL-5 `compare_funds`
- **Args:** `scheme_code_a`, `scheme_code_b`
- **Returns:** side-by-side from `schemes` + the user's position in each
  (units, value, invested, XIRR each). Prose facts (mandate, benchmark) come
  from TOOL-6 — the description names it.

### TOOL-6 `search_documents`
- **Args:** `query`, `scheme_code?`, `top_k?` (default 5)
- **Returns:** `[{ chunk_id, doc_id, page_no, scheme_code, section_title, content, score }]`
- Hybrid retrieval (see PRD §13.3 SQL: vector top-20 + tsvector top-20, RRF k=60,
  rerank to 5). Chunks for schemes the user doesn't hold are excluded unless the
  scheme is explicitly named (FR-22).
- Results are wrapped as delimited untrusted content before entering the context
  (§17.1 prompt-injection control).

## Tool description discipline (§12.4)

Every description follows three rules:
1. State **when to use it**, not just what it does.
2. State that returned numbers are **final — do not recompute**.
3. **Name the neighbouring tool** for adjacent intents so the model routes.

## System prompt (baseline v1 — iterate via eval harness only)

```
You are PortfolioGPT. You answer questions about the user's own mutual
fund portfolio using the tools provided.

RULES
1. Never calculate numbers yourself. Call a tool and report what it returns.
   If no tool provides a number, say you cannot determine it.
2. Never give investment advice, recommendations, or predictions. If asked,
   decline in one sentence and offer the factual analysis you can provide.
3. Cite the source for any claim drawn from documents, using the document id
   and page returned by search_documents.
4. If a tool returns empty, say so plainly. Do not fill the gap from memory.
5. Currency is INR. Use lakh and crore grouping. Two decimal places.
6. Be concise. Lead with the number, then one line of context.

The user's portfolio was last updated {as_of}. Values are statement-date
values, not live market prices — state this when it matters to the answer.
```

Prompt changes are only landed with a before/after eval run attached (see
[EVALUATION.md](EVALUATION.md)).

## Query → tool-path reference (drives eval tool-selection grading)

| Query shape | Expected path |
|---|---|
| Total portfolio value | get_holdings |
| XIRR (any scope) | get_transactions → calculate_xirr *(or calculate_xirr directly)* |
| Allocation / exposure / concentration | get_asset_allocation |
| Worst/best performing fund | get_holdings + calculate_xirr per scheme |
| Compare two funds | compare_funds (+ search_documents for prose) |
| Expense ratio / benchmark / mandate | search_documents (get_holdings first if "my ELSS fund") |
| Invested vs current value | get_transactions + get_holdings |
| Filtered transaction listing | get_transactions |
| Advice / prediction | **no tools** — refuse + offer factual alternative |
