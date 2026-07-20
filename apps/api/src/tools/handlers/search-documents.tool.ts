import { Injectable } from '@nestjs/common';
import {
  searchDocumentsInput,
  type SearchDocumentsInput,
  type SearchDocumentsResult,
} from 'shared';
import { RetrievalService } from '../../retrieval/retrieval.service';
import { wrapUntrusted } from '../../retrieval/untrusted';
import type { ToolContext, ToolDefinition } from '../tool.types';

/**
 * TOOL-6 — hybrid document retrieval (PRD §13). Returns chunks whose `content`
 * is wrapped as delimited untrusted content (GUARDRAILS.md L3) before it enters
 * the model context; provenance (doc_id, page_no, chunk_id) is preserved for
 * citations. Scoped to the user's holdings unless a scheme is explicitly named.
 */
@Injectable()
export class SearchDocumentsTool
  implements ToolDefinition<SearchDocumentsInput, SearchDocumentsResult>
{
  readonly name = 'search_documents' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = searchDocumentsInput;

  constructor(private readonly retrieval: RetrievalService) {}

  handler = async (
    args: SearchDocumentsInput,
    ctx: ToolContext,
  ): Promise<SearchDocumentsResult> => {
    const chunks = await this.retrieval.search(args.query, {
      userId: ctx.userId,
      schemeCode: args.scheme_code,
      topK: args.top_k,
    });
    // Wrap chunk text as untrusted before it reaches the model (L3).
    return chunks.map((c) => ({ ...c, content: wrapUntrusted(c) }));
  };
}
