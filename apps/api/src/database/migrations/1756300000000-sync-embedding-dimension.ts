import type { MigrationInterface, QueryRunner } from 'typeorm';

const DEFAULT_DIMENSIONS = 1536;

/**
 * Reconcile `doc_chunks.embedding` with the configured embedding width.
 *
 * Bedrock has no current-generation 1536-d embedding model — Titan v2 emits
 * 256/512/1024 and Cohere v3 emits 1024 — so moving embeddings onto Bedrock
 * means changing the pgvector column, which pgvector will not do in place while
 * rows of the old width exist.
 *
 * This reads the same `EMBEDDING_DIMENSIONS` the app reads (default 1536, the
 * OpenAI `text-embedding-3-small` width) so the column cannot drift from the
 * provider config. It is a no-op when they already agree, which is the case for
 * every existing deployment.
 *
 * When it does act it DELETES every row in `doc_chunks`: vectors from a
 * different model are not comparable to new ones even at equal width, so they
 * would have to be discarded regardless. `doc_chunks` is derived data — rebuild
 * it with `npm run seed:corpus`. Nothing user-owned is touched.
 */
export class SyncEmbeddingDimension1756300000000 implements MigrationInterface {
  name = 'SyncEmbeddingDimension1756300000000';

  public async up(q: QueryRunner): Promise<void> {
    await resize(q, readConfiguredDimensions());
  }

  public async down(q: QueryRunner): Promise<void> {
    await resize(q, DEFAULT_DIMENSIONS);
  }
}

function readConfiguredDimensions(): number {
  const raw = process.env.EMBEDDING_DIMENSIONS;
  if (!raw) return DEFAULT_DIMENSIONS;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(
      `EMBEDDING_DIMENSIONS must be a positive integer, got "${raw}"`,
    );
  }
  return n;
}

async function resize(q: QueryRunner, target: number): Promise<void> {
  // pgvector encodes the declared dimension directly in atttypmod.
  const [{ atttypmod: current }] = (await q.query(
    `SELECT atttypmod FROM pg_attribute
      WHERE attrelid = 'doc_chunks'::regclass AND attname = 'embedding'`,
  )) as { atttypmod: number }[];

  if (current === target) return;

  console.warn(
    `doc_chunks.embedding: resizing vector(${current}) -> vector(${target}); ` +
      `existing chunks are dropped — re-run "npm run seed:corpus" after migrating`,
  );

  // Rows of the old width block the type change, and vectors from a different
  // model are unusable anyway. ALTER TYPE rebuilds the HNSW index for us.
  await q.query(`DELETE FROM doc_chunks`);
  await q.query(
    `ALTER TABLE doc_chunks ALTER COLUMN embedding TYPE vector(${target})`,
  );
}
