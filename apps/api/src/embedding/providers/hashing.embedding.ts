import { Injectable } from '@nestjs/common';
import {
  EMBEDDING_DIMENSIONS,
  type EmbeddingProvider,
} from './embedding.provider';

/**
 * Keyless deterministic embedder: a signed feature-hashing (hashing-trick)
 * vectorizer over word tokens, L2-normalised. Not semantic like a real model —
 * but not random either: documents that share words land closer in cosine space,
 * so hybrid search demonstrably works with no API key. Swap in OpenAI for
 * production quality. Selected when OPENAI_API_KEY is unset or EMBEDDING_PROVIDER=hashing.
 */
@Injectable()
export class HashingEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'hashing';
  readonly dimensions = EMBEDDING_DIMENSIONS;

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vectorise(t));
  }

  private vectorise(text: string): number[] {
    const vec = new Float64Array(EMBEDDING_DIMENSIONS);
    const tokens = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    for (const token of tokens) {
      const h = fnv1a(token);
      const idx = h % EMBEDDING_DIMENSIONS;
      const sign = (h >>> 31) & 1 ? -1 : 1; // second bit of entropy for the sign
      vec[idx] += sign;
    }
    // L2 normalise so cosine distance is well-behaved.
    let norm = 0;
    for (const v of vec) norm += v * v;
    norm = Math.sqrt(norm) || 1;
    return Array.from(vec, (v) => v / norm);
  }
}

/** 32-bit FNV-1a hash. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
