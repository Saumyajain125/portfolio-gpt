import { Injectable } from '@nestjs/common';
import {
  TOOL_SCHEMAS,
  toolJsonSchema,
  type ToolName,
} from 'shared';
import type { ToolSpec } from '../agent/providers/provider.interface';
import { CalculateXirrTool } from './handlers/calculate-xirr.tool';
import { CompareFundsTool } from './handlers/compare-funds.tool';
import { GetAssetAllocationTool } from './handlers/get-asset-allocation.tool';
import { GetHoldingsTool } from './handlers/get-holdings.tool';
import { GetTransactionsTool } from './handlers/get-transactions.tool';
import { SearchDocumentsTool } from './handlers/search-documents.tool';
import type { ToolContext, ToolDefinition } from './tool.types';

export interface ToolDispatchResult {
  ok: boolean;
  /** JSON-serialisable payload returned to the model as the tool result. */
  result: unknown;
  /** Present when ok=false — a typed error the model can self-correct from. */
  errorCode?: 'INVALID_ARGS' | 'TOOL_ERROR' | 'UNKNOWN_TOOL';
}

/**
 * Owns the six tools: exposes provider specs and dispatches calls. Dispatch is
 * where Guard 1 (Zod arg validation → typed error as tool result) and Guard 2
 * (ownership scoping — ctx.userId is bound by the caller from the session, never
 * from model args) are enforced. AD-1 / FR-12 / FR-13.
 */
@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<ToolName, ToolDefinition>();

  constructor(
    getHoldings: GetHoldingsTool,
    getTransactions: GetTransactionsTool,
    calculateXirr: CalculateXirrTool,
    getAssetAllocation: GetAssetAllocationTool,
    compareFunds: CompareFundsTool,
    searchDocuments: SearchDocumentsTool,
  ) {
    for (const tool of [
      getHoldings,
      getTransactions,
      calculateXirr,
      getAssetAllocation,
      compareFunds,
      searchDocuments,
    ] as ToolDefinition[]) {
      this.tools.set(tool.name, tool);
    }
  }

  /** Tool definitions for the provider (name, routing description, JSON Schema). */
  specs(): ToolSpec[] {
    return (Object.keys(TOOL_SCHEMAS) as ToolName[]).map((name) => ({
      name,
      description: TOOL_SCHEMAS[name].description,
      inputSchema: toolJsonSchema(name),
    }));
  }

  async dispatch(
    name: string,
    rawArgs: unknown,
    ctx: ToolContext,
  ): Promise<ToolDispatchResult> {
    const tool = this.tools.get(name as ToolName);
    if (!tool) {
      return {
        ok: false,
        errorCode: 'UNKNOWN_TOOL',
        result: { error: `Unknown tool "${name}".` },
      };
    }

    // Guard 1 — validate args; a failure is returned to the model, not thrown.
    const parsed = tool.schema.safeParse(rawArgs);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'INVALID_ARGS',
        result: {
          error: 'Invalid arguments.',
          issues: parsed.error.issues.map((i) => ({
            path: i.path.join('.'),
            message: i.message,
          })),
        },
      };
    }

    // Guard 2 — ctx (userId) is bound by the caller; handlers scope every query
    // to it. Model-supplied args can filter but never widen ownership.
    try {
      const result = await tool.handler(parsed.data, ctx);
      return { ok: true, result };
    } catch (err) {
      return {
        ok: false,
        errorCode: 'TOOL_ERROR',
        result: { error: 'Tool execution failed.' },
      };
    }
  }
}
