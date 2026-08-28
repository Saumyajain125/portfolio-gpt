/**
 * Embedding provider abstraction. OpenAI `text-embedding-3-small` (1536d) or
 * Bedrock Titan (`amazon.titan-embed-text-v2:0`, 1024d) in deploy; a
 * deterministic keyless embedder for dev/CI.
 *
 * Every provider must emit vectors of `EMBEDDING_DIMENSIONS`, which has to match
 * the `doc_chunks.embedding vector(N)` column — pgvector rejects a mismatch at
 * insert time. Changing models across dimensions therefore means a migration
 * plus a corpus re-seed; see docs/AWS-BEDROCK.md.
 */
export interface EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');

export type EmbeddingProviderName = 'openai' | 'bedrock' | 'hashing';

/**
 * The embedder this environment will actually use. Shared by the Nest factory
 * and the eval harness, which records it on every scorecard — retrieval metrics
 * are only comparable across runs that embedded the same way.
 */
export function resolveEmbeddingProviderName(): EmbeddingProviderName {
  const choice = process.env.EMBEDDING_PROVIDER;
  if (choice === 'hashing') return 'hashing';
  if (choice === 'bedrock') return 'bedrock';
  if (choice === 'openai' || process.env.OPENAI_API_KEY) return 'openai';
  // Keyless dev default.
  return 'hashing';
}

/** Kept at the OpenAI/pgvector default of 1536 unless overridden. */
export const EMBEDDING_DIMENSIONS = resolveDimensions();

function resolveDimensions(): number {
  const raw = process.env.EMBEDDING_DIMENSIONS;
  if (!raw) return 1536;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(
      `EMBEDDING_DIMENSIONS must be a positive integer, got "${raw}"`,
    );
  }
  return n;
}

/** Format a vector for a pgvector parameter: '[0.1,0.2,...]'. */
export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`;
}
