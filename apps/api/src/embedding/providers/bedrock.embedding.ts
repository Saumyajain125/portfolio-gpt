import {
  BedrockRuntimeClient,
  InvokeModelCommand,
} from '@aws-sdk/client-bedrock-runtime';
import { Injectable } from '@nestjs/common';
import {
  EMBEDDING_DIMENSIONS,
  type EmbeddingProvider,
} from './embedding.provider';

const DEFAULT_MODEL = 'amazon.titan-embed-text-v2:0';

/** Titan v2 is the only Titan generation that accepts an output `dimensions`. */
const TITAN_V2_DIMENSIONS = [256, 512, 1024];
/** Titan G1 (v1) has a fixed 1536-d output — the OpenAI-compatible width. */
const TITAN_V1_DIMENSIONS = 1536;

/**
 * Amazon Titan Text Embeddings via Bedrock. Selected with
 * `EMBEDDING_PROVIDER=bedrock`.
 *
 * Titan embeds one text per InvokeModel call, so batches are fanned out with
 * bounded concurrency rather than sent as a single request the way the OpenAI
 * endpoint accepts them.
 *
 * Cohere Embed v3 is deliberately not wired up here: it distinguishes
 * `search_document` from `search_query` inputs, which this provider interface
 * has no way to express, and defaulting every call to one of them would quietly
 * degrade query-side retrieval.
 */
@Injectable()
export class BedrockEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'bedrock';
  readonly dimensions = EMBEDDING_DIMENSIONS;
  private readonly model = process.env.EMBEDDING_MODEL ?? DEFAULT_MODEL;
  private readonly concurrency = Number(process.env.EMBEDDING_CONCURRENCY ?? 4);

  private client?: BedrockRuntimeClient;
  private get bedrock(): BedrockRuntimeClient {
    return (this.client ??= new BedrockRuntimeClient({
      region: process.env.BEDROCK_REGION ?? process.env.AWS_REGION,
    }));
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (texts.length === 0) return [];
    this.assertModelMatchesDimensions();

    const out = new Array<number[]>(texts.length);
    // Bounded fan-out: one in-flight request per worker, indices claimed off a
    // shared cursor so a slow chunk doesn't stall a whole batch.
    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(this.concurrency, texts.length) },
      async () => {
        for (let i = cursor++; i < texts.length; i = cursor++) {
          out[i] = await this.embedOne(texts[i]);
        }
      },
    );
    await Promise.all(workers);
    return out;
  }

  private async embedOne(text: string): Promise<number[]> {
    const body: Record<string, unknown> = { inputText: text };
    if (this.isTitanV2) {
      body.dimensions = this.dimensions;
      body.normalize = true;
    }

    const res = await this.bedrock.send(
      new InvokeModelCommand({
        modelId: this.model,
        contentType: 'application/json',
        accept: 'application/json',
        body: JSON.stringify(body),
      }),
    );

    const json = JSON.parse(new TextDecoder().decode(res.body)) as {
      embedding?: number[];
    };
    if (!json.embedding) {
      throw new Error(
        `Bedrock embedding response from ${this.model} had no "embedding" field`,
      );
    }
    if (json.embedding.length !== this.dimensions) {
      throw new Error(
        `Bedrock model ${this.model} returned ${json.embedding.length}-d vectors ` +
          `but EMBEDDING_DIMENSIONS is ${this.dimensions}`,
      );
    }
    return json.embedding;
  }

  private get isTitanV2(): boolean {
    return this.model.startsWith('amazon.titan-embed-text-v2');
  }

  /**
   * Fail loudly at the first embed rather than letting pgvector reject the
   * insert with a dimension error that points at the wrong layer.
   */
  private assertModelMatchesDimensions(): void {
    if (this.isTitanV2 && !TITAN_V2_DIMENSIONS.includes(this.dimensions)) {
      throw new Error(
        `${this.model} supports ${TITAN_V2_DIMENSIONS.join('/')}-d output; ` +
          `EMBEDDING_DIMENSIONS is ${this.dimensions}. Set EMBEDDING_DIMENSIONS=1024 ` +
          `(and migrate doc_chunks.embedding to vector(1024)), or use ` +
          `amazon.titan-embed-text-v1 to stay at 1536.`,
      );
    }
    if (
      this.model.startsWith('amazon.titan-embed-text-v1') &&
      this.dimensions !== TITAN_V1_DIMENSIONS
    ) {
      throw new Error(
        `${this.model} emits fixed ${TITAN_V1_DIMENSIONS}-d output; ` +
          `EMBEDDING_DIMENSIONS is ${this.dimensions}.`,
      );
    }
  }
}
