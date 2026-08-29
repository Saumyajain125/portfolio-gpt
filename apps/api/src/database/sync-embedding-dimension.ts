import 'dotenv/config';
import '../config/pg-date';
import { AppDataSource } from './data-source';

/**
 * Reconcile `doc_chunks.embedding` with the configured `EMBEDDING_DIMENSIONS`.
 *
 * This is a maintenance script, not a migration, and deliberately so. The
 * `SyncEmbeddingDimension` migration does the right thing on a fresh database,
 * but TypeORM records a migration as executed exactly once — so changing
 * EMBEDDING_DIMENSIONS later leaves it inert, and `npm run migrate` cheerfully
 * reports "No migrations are pending" while the column keeps its old width.
 * Migrations are meant to be deterministic; a config-driven one cannot also be
 * repeatable. This script is idempotent and safe to run any time.
 *
 * When the width changes it DELETES every row in `doc_chunks`: pgvector cannot
 * resize a column holding rows of the old width, and vectors from a different
 * model are not comparable to new ones anyway. `doc_chunks` is derived data —
 * rebuild it with `npm run seed:corpus`. Nothing user-owned is touched.
 *
 *   npm run embeddings:sync
 */
async function main(): Promise<void> {
  const raw = process.env.EMBEDDING_DIMENSIONS;
  const target = raw ? Number(raw) : 1536;
  if (!Number.isInteger(target) || target <= 0) {
    throw new Error(`EMBEDDING_DIMENSIONS must be a positive integer, got "${raw}"`);
  }

  const ds = await AppDataSource.initialize();
  try {
    // pgvector encodes the declared dimension directly in atttypmod.
    const [{ atttypmod: current }] = (await ds.query(
      `SELECT atttypmod FROM pg_attribute
        WHERE attrelid = 'doc_chunks'::regclass AND attname = 'embedding'`,
    )) as { atttypmod: number }[];

    if (current === target) {
      console.log(`doc_chunks.embedding already vector(${target}) — nothing to do.`);
      return;
    }

    const [{ count }] = (await ds.query(
      `SELECT COUNT(*)::int AS count FROM doc_chunks`,
    )) as { count: number }[];

    console.warn(
      `resizing doc_chunks.embedding vector(${current}) -> vector(${target}); ` +
        `dropping ${count} chunk(s) — re-run "npm run seed:corpus" afterwards`,
    );

    await ds.query(`DELETE FROM doc_chunks`);
    // ALTER TYPE rebuilds the HNSW index for us.
    await ds.query(
      `ALTER TABLE doc_chunks ALTER COLUMN embedding TYPE vector(${target})`,
    );
    console.log(`doc_chunks.embedding is now vector(${target}).`);
  } finally {
    await ds.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
