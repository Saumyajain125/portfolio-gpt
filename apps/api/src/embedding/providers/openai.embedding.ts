import { Injectable } from '@nestjs/common';
import {
  EMBEDDING_DIMENSIONS,
  type EmbeddingProvider,
} from './embedding.provider';

/**
 * OpenAI text-embedding-3-small (1536d). Uses the REST API directly to avoid an
 * extra SDK dependency. Selected when OPENAI_API_KEY is set.
 */
@Injectable()
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'openai';
  readonly dimensions = EMBEDDING_DIMENSIONS;
  private readonly model = process.env.EMBEDDING_MODEL ?? 'text-embedding-3-small';

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: JSON.stringify({ model: this.model, input: texts }),
    });
    if (!res.ok) {
      throw new Error(`Embedding request failed: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as { data: { embedding: number[] }[] };
    return json.data.map((d) => d.embedding);
  }
}
