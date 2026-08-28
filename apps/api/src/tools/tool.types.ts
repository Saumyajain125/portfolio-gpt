import type { ZodType } from 'zod';
import type { ToolName } from 'shared';

/**
 * Execution context bound by the tool layer from the session — never from
 * model-supplied arguments. Every handler's SQL filters by ctx.userId (FR-13).
 * traceId carries the request correlation id so a scoping violation is traceable
 * (GUARDRAILS.md L2 #6).
 */
export interface ToolContext {
  userId: string;
  conversationId: string;
  traceId: string;
}

/**
 * Declared side effect of a tool. The registry asserts every tool is 'none' at
 * boot (GUARDRAILS.md L2 #3): no tool may write, send, mutate, or call a
 * side-effecting external API, so a successful prompt injection can only produce
 * a wrong answer, never a wrong action.
 */
export type ToolSideEffect = 'none' | 'write' | 'send' | 'external';

/** A tool: its input schema (Guard 1 validation) and its scoped handler. */
export interface ToolDefinition<I = unknown, O = unknown> {
  name: ToolName;
  sideEffect: ToolSideEffect;
  schema: ZodType<I>;
  handler: (args: I, ctx: ToolContext) => Promise<O>;
}

export const TOOL_HANDLERS = Symbol('TOOL_HANDLERS');

/**
 * A tool as advertised to the model: name, routing description, and the JSON
 * Schema derived from the Zod definition in libs/shared. Bound to the chat model
 * by the graph; the schema the model sees and the schema `dispatch` validates
 * against come from the same source, so they cannot drift.
 */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}
