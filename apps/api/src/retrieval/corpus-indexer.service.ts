import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { chunkDocument } from '../embedding/chunker';
import {
  CORPUS_FACTS,
  renderFactsheet,
  type CorpusFact,
} from '../embedding/corpus/corpus.data';
import {
  EMBEDDING_PROVIDER,
  toVectorLiteral,
  type EmbeddingProvider,
} from '../embedding/providers/embedding.provider';

export interface IndexResult {
  documents: number;
  chunks: number;
}

/**
 * Indexes the (synthetic) corpus into corpus_documents + doc_chunks: render →
 * section-aware chunk → embed → write with the vector. Idempotent per document.
 * The corpus is static build-time content, so this is a seed step rather than a
 * per-upload queue (AD — see ARCHITECTURE.md).
 */
@Injectable()
export class CorpusIndexer {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider,
  ) {}

  async indexAll(): Promise<IndexResult> {
    let chunks = 0;
    for (const fact of CORPUS_FACTS) chunks += await this.indexOne(fact);
    return { documents: CORPUS_FACTS.length, chunks };
  }

  private async indexOne(fact: CorpusFact): Promise<number> {
    await this.db.query(
      `INSERT INTO corpus_documents (doc_id, scheme_code, doc_type, title, source_url)
       VALUES ($1, $2, 'FACTSHEET', $3, $4)
       ON CONFLICT (doc_id) DO UPDATE
         SET scheme_code = EXCLUDED.scheme_code,
             title = EXCLUDED.title,
             source_url = EXCLUDED.source_url`,
      [fact.docId, fact.schemeCode, fact.title, fact.sourceUrl],
    );

    // Re-index cleanly: drop this doc's chunks first.
    await this.db.query('DELETE FROM doc_chunks WHERE doc_id = $1', [fact.docId]);

    const chunks = chunkDocument(renderFactsheet(fact));
    if (chunks.length === 0) return 0;

    const vectors = await this.embedder.embed(chunks.map((c) => c.content));
    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i];
      await this.db.query(
        `INSERT INTO doc_chunks (scheme_code, doc_id, page_no, section_title, content, embedding)
         VALUES ($1, $2, $3, $4, $5, $6::vector)`,
        [fact.schemeCode, fact.docId, c.pageNo, c.sectionTitle, c.content, toVectorLiteral(vectors[i])],
      );
    }
    return chunks.length;
  }
}
