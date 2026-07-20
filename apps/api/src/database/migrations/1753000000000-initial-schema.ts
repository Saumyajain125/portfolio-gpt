import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial schema — full DDL from docs/DATA-MODEL.md. Invariants:
 * every user-owned table carries user_id; money is numeric (units 18,4 /
 * currency 18,2 / NAV 12,4); external_ref is the idempotency conflict target.
 */
export class InitialSchema1753000000000 implements MigrationInterface {
  name = 'InitialSchema1753000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS vector`);

    await q.query(`
      CREATE TABLE users (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        kind        text NOT NULL DEFAULT 'demo' CHECK (kind IN ('demo','real')),
        created_at  timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE schemes (
        scheme_code  text PRIMARY KEY,
        name         text NOT NULL,
        amc          text NOT NULL,
        category     text NOT NULL,
        sub_category text,
        market_cap   text,
        isin         text,
        aliases      text[] NOT NULL DEFAULT '{}'
      )`);

    await q.query(`
      CREATE TABLE documents (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        s3_key         text NOT NULL,
        file_hash      text NOT NULL,
        registrar      text,
        status         text NOT NULL DEFAULT 'QUEUED'
                       CHECK (status IN ('QUEUED','PARSING','PARSED','FAILED')),
        error_code     text,
        warnings       jsonb NOT NULL DEFAULT '[]',
        statement_from date,
        statement_to   date,
        created_at     timestamptz NOT NULL DEFAULT now(),
        parsed_at      timestamptz,
        UNIQUE (user_id, file_hash)
      )`);

    await q.query(`
      CREATE TABLE folios (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        folio_no    text NOT NULL,
        amc         text NOT NULL,
        UNIQUE (user_id, folio_no)
      )`);

    await q.query(`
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
      )`);
    await q.query(`CREATE INDEX ON holdings (user_id, as_of DESC)`);

    await q.query(`
      CREATE TABLE transactions (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        folio_id     uuid NOT NULL REFERENCES folios(id) ON DELETE CASCADE,
        scheme_code  text NOT NULL REFERENCES schemes(scheme_code),
        txn_date     date NOT NULL,
        txn_type     text NOT NULL,
        amount       numeric(18,2) NOT NULL,
        units        numeric(18,4),
        nav          numeric(12,4),
        external_ref text NOT NULL,
        UNIQUE (external_ref)
      )`);
    await q.query(`CREATE INDEX ON transactions (user_id, scheme_code, txn_date)`);

    await q.query(`
      CREATE TABLE corpus_documents (
        doc_id      text PRIMARY KEY,
        scheme_code text REFERENCES schemes(scheme_code),
        doc_type    text NOT NULL CHECK (doc_type IN ('SID','FACTSHEET','FUND_PAGE')),
        title       text NOT NULL,
        source_url  text
      )`);

    await q.query(`
      CREATE TABLE doc_chunks (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        scheme_code   text REFERENCES schemes(scheme_code),
        doc_id        text NOT NULL REFERENCES corpus_documents(doc_id) ON DELETE CASCADE,
        page_no       int,
        section_title text,
        content       text NOT NULL,
        embedding     vector(1536) NOT NULL,
        tsv           tsvector GENERATED ALWAYS AS (to_tsvector('english', content)) STORED
      )`);
    await q.query(
      `CREATE INDEX ON doc_chunks USING hnsw (embedding vector_cosine_ops)
       WITH (m = 16, ef_construction = 64)`,
    );
    await q.query(`CREATE INDEX ON doc_chunks USING gin (tsv)`);
    await q.query(`CREATE INDEX ON doc_chunks (scheme_code)`);

    await q.query(`
      CREATE TABLE conversations (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE messages (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role            text NOT NULL CHECK (role IN ('user','assistant')),
        content         jsonb NOT NULL,
        input_tokens    int,
        output_tokens   int,
        latency_ms      int,
        created_at      timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX ON messages (conversation_id, created_at)`);

    await q.query(`
      CREATE TABLE tool_calls (
        id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        message_id   uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        seq          int NOT NULL,
        tool_name    text NOT NULL,
        args         jsonb NOT NULL,
        result_bytes int,
        latency_ms   int NOT NULL,
        ok           boolean NOT NULL,
        error_code   text
      )`);
    await q.query(`CREATE INDEX ON tool_calls (message_id, seq)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const table of [
      'tool_calls',
      'messages',
      'conversations',
      'doc_chunks',
      'corpus_documents',
      'transactions',
      'holdings',
      'folios',
      'documents',
      'schemes',
      'users',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${table}`);
    }
  }
}
