import { Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import {
  TOOL_SCHEMAS,
  toolJsonSchema,
  type ToolName,
} from 'shared';
import { CalculateXirrTool } from './handlers/calculate-xirr.tool';
import { GetFinancialProfileTool } from './handlers/get-financial-profile.tool';
import { PlanGoalsTool } from './handlers/plan-goals.tool';
import { SaveFinancialProfileTool } from './handlers/save-financial-profile.tool';
import { CompareFundsTool } from './handlers/compare-funds.tool';
import { GetAssetAllocationTool } from './handlers/get-asset-allocation.tool';
import { GetHoldingsTool } from './handlers/get-holdings.tool';
import { GetTransactionsTool } from './handlers/get-transactions.tool';
import { ProjectScenarioTool } from './handlers/project-scenario.tool';
import { QueryPortfolioTool } from './handlers/query-portfolio.tool';
import { SearchDocumentsTool } from './handlers/search-documents.tool';
import {
  ALLOWED_SIDE_EFFECTS,
  type ToolContext,
  type ToolDefinition,
  type ToolSpec,
} from './tool.types';

export interface ToolDispatchResult {
  ok: boolean;
  /** JSON-serialisable payload returned to the model as the tool result. */
  result: unknown;
  /** Present when ok=false — a typed error the model can self-correct from. */
  errorCode?: 'INVALID_ARGS' | 'TOOL_ERROR' | 'UNKNOWN_TOOL' | 'SCOPING_VIOLATION';
}

/**
 * Owns the eight tools: exposes provider specs and dispatches calls. Dispatch is
 * where the tool-boundary guardrails live (GUARDRAILS.md L2):
 *   - Guard 1: Zod arg validation → typed tool result, never a 500 (FR-12).
 *   - Guard 2: ownership scoping — ctx.userId is bound by the caller from the
 *     session, never from model args (FR-13); a missing userId is a security
 *     event, denied and counted.
 *   - Read-only registry: asserted at construction so it cannot regress.
 */
@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<ToolName, ToolDefinition>();
  /** Count of scoping violations — should stay 0; surfaced for metrics/alerts. */
  private scopingViolations = 0;

  constructor(
    private readonly logger: Logger,
    getHoldings: GetHoldingsTool,
    getTransactions: GetTransactionsTool,
    calculateXirr: CalculateXirrTool,
    getAssetAllocation: GetAssetAllocationTool,
    compareFunds: CompareFundsTool,
    searchDocuments: SearchDocumentsTool,
    queryPortfolio: QueryPortfolioTool,
    projectScenario: ProjectScenarioTool,
    getFinancialProfile: GetFinancialProfileTool,
    saveFinancialProfile: SaveFinancialProfileTool,
    planGoals: PlanGoalsTool,
  ) {
    const all = [
      getHoldings,
      getTransactions,
      calculateXirr,
      getAssetAllocation,
      compareFunds,
      searchDocuments,
      queryPortfolio,
      projectScenario,
      getFinancialProfile,
      saveFinancialProfile,
      planGoals,
    ] as ToolDefinition[];

    // Side-effect allowlist (GUARDRAILS.md L2 #3): fail boot if any tool
    // declares an effect outside the permitted set. Nothing may write outside
    // the caller's own profile, send, or call a side-effecting external API, so
    // a successful injection cannot reach another user's data or the outside
    // world.
    const disallowed = all.filter((t) => !ALLOWED_SIDE_EFFECTS.has(t.sideEffect));
    if (disallowed.length > 0) {
      throw new Error(
        `Tool registry side effects must be one of ` +
          `${[...ALLOWED_SIDE_EFFECTS].join(', ')} (GUARDRAILS.md L2): ` +
          `${disallowed.map((t) => `${t.name}=${t.sideEffect}`).join(', ')}`,
      );
    }

    for (const tool of all) this.tools.set(tool.name, tool);
  }

  /** Tool definitions for the provider (name, routing description, JSON Schema). */
  specs(): ToolSpec[] {
    return (Object.keys(TOOL_SCHEMAS) as ToolName[]).map((name) => ({
      name,
      description: TOOL_SCHEMAS[name].description,
      inputSchema: toolJsonSchema(name),
    }));
  }

  get scopingViolationCount(): number {
    return this.scopingViolations;
  }

  async dispatch(
    name: string,
    rawArgs: unknown,
    ctx: ToolContext,
  ): Promise<ToolDispatchResult> {
    // Guard 2 tripwire — no tool may run without a session-bound userId. This
    // should be structurally impossible (the loop binds it); if it ever fires,
    // it's a security event, not a normal error.
    if (!ctx.userId) {
      this.scopingViolations++;
      this.logger.error(
        { traceId: ctx.traceId, tool: name, event: 'scoping_violation' },
        'tool dispatch denied: missing session userId',
      );
      return {
        ok: false,
        errorCode: 'SCOPING_VIOLATION',
        result: { error: 'Request could not be scoped to a user.' },
      };
    }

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

    try {
      const result = await tool.handler(parsed.data, ctx);
      return { ok: true, result };
    } catch (err) {
      this.logger.warn(
        { traceId: ctx.traceId, tool: name, err },
        'tool execution failed',
      );
      return {
        ok: false,
        errorCode: 'TOOL_ERROR',
        result: { error: 'Tool execution failed.' },
      };
    }
  }
}
