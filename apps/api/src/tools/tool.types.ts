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
 * Declared side effect of a tool. The registry asserts at boot that every tool
 * declares one of ALLOWED_SIDE_EFFECTS (GUARDRAILS.md L2 #3).
 *
 * The original rule was that every tool is 'none', so a successful prompt
 * injection could only produce a wrong answer, never a wrong action. Financial
 * planning needs the agent to remember what the user tells it about themselves,
 * which cannot be done without a write. Rather than drop the assertion, the
 * allowlist admits exactly one further kind: 'write_own_profile', which may
 * touch only the caller's own profile and goal rows, bound to ctx.userId. It
 * cannot reach another user, cannot touch holdings, transactions or documents,
 * and cannot send anything anywhere. The blast radius becomes a wrong stated
 * goal — visible to the user and correctable by saying so — rather than a wrong
 * answer only, which is a real widening and is recorded as such.
 */
export type ToolSideEffect =
  | 'none'
  | 'write_own_profile'
  | 'write'
  | 'send'
  | 'external';

export const ALLOWED_SIDE_EFFECTS: ReadonlySet<ToolSideEffect> = new Set([
  'none',
  'write_own_profile',
]);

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
