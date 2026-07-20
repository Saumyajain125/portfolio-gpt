import { Injectable } from '@nestjs/common';
import {
  searchDocumentsInput,
  type SearchDocumentsInput,
  type SearchDocumentsResult,
} from 'shared';
import type { ToolContext, ToolDefinition } from '../tool.types';

/**
 * TOOL-6 — hybrid document retrieval. Phase 2 ships a stub returning no chunks so
 * the model gracefully reports "no document data"; Phase 3 replaces this handler
 * with the real pgvector + tsvector RRF search (PRD §13). Interface is final.
 */
@Injectable()
export class SearchDocumentsTool
  implements ToolDefinition<SearchDocumentsInput, SearchDocumentsResult>
{
  readonly name = 'search_documents' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = searchDocumentsInput;

  handler = async (
    _args: SearchDocumentsInput,
    _ctx: ToolContext,
  ): Promise<SearchDocumentsResult> => {
    return []; // no corpus indexed yet (Phase 3)
  };
}
