import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { DocumentChunk } from 'shared';
import {
  EMBEDDING_PROVIDER,
  toVectorLiteral,
  type EmbeddingProvider,
} from '../embedding/providers/embedding.provider';

export interface RetrievalOptions {
  userId: string;
  schemeCode?: string;
  topK?: number;
}

const RRF_K = 60; // reciprocal-rank-fusion constant (PRD §13.3)
const CANDIDATES = 20; // top-N from each retriever before fusion
const DEFAULT_TOP_K = 5;

/**
 * Hybrid retrieval (PRD §13.3): vector (pgvector cosine) top-20 fused with
 * keyword (tsvector) top-20 by reciprocal rank fusion, reranked to top-k. Vector
 * search alone loses on exact scheme names / ISINs / expense-ratio numbers;
 * keyword alone loses on paraphrase — the fusion covers both.
 *
 * Holder-scheme filter (FR-22): restrict to schemes the user holds unless a
 * scheme_code is explicitly named.
 */
@Injectable()
export class RetrievalService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @Inject(EMBEDDING_PROVIDER) private readonly embedder: EmbeddingProvider,
  ) {}

  async search(query: string, opts: RetrievalOptions): Promise<DocumentChunk[]> {
    const [queryVec] = await this.embedder.embed([query]);
    const topK = Math.min(opts.topK ?? DEFAULT_TOP_K, 10);

    // Scope: an explicit scheme wins (may be a scheme the user doesn't hold);
    // otherwise restrict to the user's held schemes (or scheme-agnostic chunks).
    const scope = opts.schemeCode
      ? { sql: 'c.scheme_code = $4', value: opts.schemeCode }
      : {
          sql: '(c.scheme_code IN (SELECT DISTINCT scheme_code FROM holdings WHERE user_id = $4) OR c.scheme_code IS NULL)',
          value: opts.userId,
        };

    const rows: {
      id: string;
      doc_id: string;
      page_no: number | null;
      scheme_code: string | null;
      section_title: string | null;
      content: string;
      rrf: string;
    }[] = await this.db.query(
      `WITH vec AS (
         SELECT c.id, ROW_NUMBER() OVER (ORDER BY c.embedding <=> $1::vector) AS rnk
         FROM doc_chunks c
         WHERE ${scope.sql}
         ORDER BY c.embedding <=> $1::vector
         LIMIT ${CANDIDATES}
       ),
       kw AS (
         SELECT c.id, ROW_NUMBER() OVER (
                  ORDER BY ts_rank(c.tsv, plainto_tsquery('english', $2)) DESC
                ) AS rnk
         FROM doc_chunks c
         WHERE c.tsv @@ plainto_tsquery('english', $2) AND ${scope.sql}
         -- Without this ORDER BY the LIMIT takes an arbitrary ${CANDIDATES} rows
         -- rather than the best-ranked ones: the window function fixes rnk, but
         -- row order into the LIMIT is not guaranteed. The vector arm below
         -- already orders explicitly for the same reason.
         ORDER BY ts_rank(c.tsv, plainto_tsquery('english', $2)) DESC
         LIMIT ${CANDIDATES}
       )
       SELECT c.id, c.doc_id, c.page_no, c.scheme_code, c.section_title, c.content,
              COALESCE(1.0 / (${RRF_K} + vec.rnk), 0)
            + COALESCE(1.0 / (${RRF_K} + kw.rnk), 0) AS rrf
       FROM doc_chunks c
       LEFT JOIN vec ON vec.id = c.id
       LEFT JOIN kw ON kw.id = c.id
       WHERE vec.id IS NOT NULL OR kw.id IS NOT NULL
       ORDER BY rrf DESC
       LIMIT $3`,
      [toVectorLiteral(queryVec), query, topK, scope.value],
    );

    return rows.map((r) => ({
      chunk_id: r.id,
      doc_id: r.doc_id,
      page_no: r.page_no,
      scheme_code: r.scheme_code,
      section_title: r.section_title,
      content: r.content,
      score: Math.round(Number(r.rrf) * 1e6) / 1e6,
    }));
  }
}
