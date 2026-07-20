# Data Model

> Expands [PRD.md](PRD.md) §14 into the full DDL. The PRD gives `holdings` and
> `doc_chunks` verbatim; the rest is derived from the ER figure and design notes.
> TypeORM entities must match this file; migrations are the source of truth once
> generated.

## Design invariants (PRD §14.1)

- Every user-owned table carries `user_id` directly (even when derivable by join)
  so the ownership predicate in every tool query is trivial and auditable.
- Money/units are `numeric`, never float: units `(18,4)`, currency `(18,2)`, NAV `(12,4)`.
- `transactions.external_ref` (a `sha1` over user_id + statement-row fields) is the
  conflict target for idempotent re-upload (FR-07). Including user_id keeps the
  globally-unique key from colliding across users who upload the same statement.
- `schemes` is shared reference data — the join point between structured holdings
  and unstructured `doc_chunks`.
- `messages.content` is JSONB in provider message format for exact eval replay.

## DDL

```sql
CREATE EXTENSION IF NOT EXISTS vector;

-- ── Identity ────────────────────────────────────────────────────────────
-- v1: single seeded user + demo-session users. No auth tables (PRD §7.3).
CREATE TABLE users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL DEFAULT 'demo' CHECK (kind IN ('demo','real')),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ── Reference data (shared across users) ────────────────────────────────
CREATE TABLE schemes (
  scheme_code text PRIMARY KEY,          -- AMFI code
  name        text NOT NULL,
  amc         text NOT NULL,
  category    text NOT NULL,             -- equity | debt | hybrid | ...
  sub_category text,                     -- flexicap | smallcap | ELSS | ...
  market_cap  text,                      -- large | mid | small | multi | n/a
  isin        text,
  aliases     text[] NOT NULL DEFAULT '{}'  -- fuzzy-match variants (§11.1 step 4)
);

-- ── Ingestion ───────────────────────────────────────────────────────────
CREATE TABLE documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  s3_key       text NOT NULL,
  file_hash    text NOT NULL,            -- idempotent re-upload check (FR-07)
  registrar    text,                     -- CAMS | KFINTECH, set after detection
  status       text NOT NULL DEFAULT 'QUEUED'
               CHECK (status IN ('QUEUED','PARSING','PARSED','FAILED')),
  error_code   text,                     -- ERR_* taxonomy, PRD §11.2
  warnings     jsonb NOT NULL DEFAULT '[]',  -- e.g. ERR_RECONCILE detail
  statement_from date,
  statement_to   date,
  created_at   timestamptz NOT NULL DEFAULT now(),
  parsed_at    timestamptz,
  UNIQUE (user_id, file_hash)
);

CREATE TABLE folios (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  folio_no    text NOT NULL,
  amc         text NOT NULL,
  UNIQUE (user_id, folio_no)
);

-- ── Portfolio (PRD verbatim) ────────────────────────────────────────────
CREATE TABLE holdings (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folio_id      uuid NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
  scheme_code   text NOT NULL REFERENCES schemes(scheme_code),
  units         numeric(18,4) NOT NULL,
  nav           numeric(12,4) NOT NULL,
  current_value numeric(18,2) GENERATED ALWAYS AS (units * nav) STORED,
  as_of         date NOT NULL,
  UNIQUE (folio_id, scheme_code, as_of)
);
CREATE INDEX ON holdings (user_id, as_of DESC);

CREATE TABLE transactions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folio_id     uuid NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
  scheme_code  text NOT NULL REFERENCES schemes(scheme_code),
  txn_date     date NOT NULL,
  txn_type     text NOT NULL,            -- PURCHASE | PURCHASE_SIP | REDEMPTION |
                                         -- SWITCH_IN | SWITCH_OUT | DIVIDEND_PAYOUT |
                                         -- DIVIDEND_REINVEST | STT_TAX | STAMP_DUTY
  amount       numeric(18,2) NOT NULL,   -- signed: outflows negative for XIRR
  units        numeric(18,4),
  nav          numeric(12,4),
  external_ref text NOT NULL,            -- sha1(user_id, folio_no, date, type, amount, units)
  UNIQUE (external_ref)
);
CREATE INDEX ON transactions (user_id, scheme_code, txn_date);

-- ── Retrieval corpus (PRD verbatim + section metadata from §13.2) ───────
CREATE TABLE corpus_documents (
  doc_id      text PRIMARY KEY,          -- e.g. 'sid-hdfc-flexi'
  scheme_code text REFERENCES schemes(scheme_code),
  doc_type    text NOT NULL CHECK (doc_type IN ('SID','FACTSHEET','FUND_PAGE')),
  title       text NOT NULL,
  source_url  text
);

CREATE TABLE doc_chunks (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scheme_code   text REFERENCES schemes(scheme_code),
  doc_id        text NOT NULL REFERENCES corpus_documents(doc_id) ON DELETE CASCADE,
  page_no       int,
  section_title text,
  content       text NOT NULL,
  embedding     vector(1536) NOT NULL,
  tsv           tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED
);
CREATE INDEX ON doc_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
CREATE INDEX ON doc_chunks USING gin (tsv);
CREATE INDEX ON doc_chunks (scheme_code);

-- ── Conversation & observability ────────────────────────────────────────
CREATE TABLE conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user','assistant')),
  content         jsonb NOT NULL,        -- provider message format, replayable
  input_tokens    int,
  output_tokens   int,
  latency_ms      int,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON messages (conversation_id, created_at);

CREATE TABLE tool_calls (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id   uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  seq          int NOT NULL,             -- order within the turn
  tool_name    text NOT NULL,
  args         jsonb NOT NULL,           -- value fields masked at log time, raw here
  result_bytes int,
  latency_ms   int NOT NULL,
  ok           boolean NOT NULL,
  error_code   text
);
CREATE INDEX ON tool_calls (message_id, seq);
```

## Notes for implementation

- **XIRR cashflow convention:** purchases/SIPs are negative flows, redemptions and
  the terminal current value positive. `STAMP_DUTY`/`STT_TAX` rows are excluded
  from cashflows but retained in the ledger.
- **Reconciliation (§11.1 step 5):** recompute closing units per (folio, scheme)
  from `transactions` and compare with parsed closing balance; mismatch > 0.01
  units → append to `documents.warnings`, do not fail the parse.
- **Cascade delete path (§17.3):** deleting a `documents` row cascades folios →
  holdings/transactions; deleting a `users` row removes everything including
  conversations.
- **Demo/eval separation:** the frozen eval portfolio is a *separate seeded user*
  from the public demo user, so demo interactions can never drift eval expectations.
