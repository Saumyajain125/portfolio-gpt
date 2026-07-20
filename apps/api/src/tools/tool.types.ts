import type { ZodType } from 'zod';
import type { ToolName } from 'shared';

/**
 * Execution context bound by the tool layer from the session — never from
 * model-supplied arguments. Every handler's SQL filters by ctx.userId (FR-13).
 */
export interface ToolContext {
  userId: string;
}

/** A tool: its input schema (Guard 1 validation) and its scoped handler. */
export interface ToolDefinition<I = unknown, O = unknown> {
  name: ToolName;
  schema: ZodType<I>;
  handler: (args: I, ctx: ToolContext) => Promise<O>;
}

export const TOOL_HANDLERS = Symbol('TOOL_HANDLERS');
