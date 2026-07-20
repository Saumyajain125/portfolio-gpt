/**
 * Embedding provider abstraction. OpenAI text-embedding-3-small (1536d) in
 * deploy; a deterministic keyless embedder for dev/CI. Both emit 1536-d vectors
 * to match the `doc_chunks.embedding vector(1536)` column.
 */
export interface EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');

export const EMBEDDING_DIMENSIONS = 1536;

/** Format a vector for a pgvector parameter: '[0.1,0.2,...]'. */
export function toVectorLiteral(vec: number[]): string {
  return `[${vec.join(',')}]`;
}
