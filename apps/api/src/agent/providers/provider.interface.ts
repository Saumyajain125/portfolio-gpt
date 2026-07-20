/**
 * Provider abstraction (PRD Q-1 / AD in docs/ARCHITECTURE.md): the agent loop
 * consumes normalized events so the underlying LLM vendor is swappable.
 * Messages are stored and passed in the provider's native format (JSONB in
 * `messages.content`) so conversations replay exactly.
 */

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema derived from the Zod definition in libs/shared. */
  inputSchema: Record<string, unknown>;
}

/** Provider-native message; Anthropic MessageParam-shaped for the default adapter. */
export interface ProviderMessage {
  role: 'user' | 'assistant';
  content: unknown;
}

export type ProviderEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | {
      type: 'message_end';
      stopReason: 'end_turn' | 'tool_use' | 'max_tokens';
      usage: { inputTokens: number; outputTokens: number };
    };

export interface StreamOptions {
  system: string;
  messages: ProviderMessage[];
  tools?: ToolSpec[];
  maxTokens?: number;
}

export interface AgentProvider {
  readonly name: string;
  stream(opts: StreamOptions): AsyncIterable<ProviderEvent>;
}

export const AGENT_PROVIDER = Symbol('AGENT_PROVIDER');
