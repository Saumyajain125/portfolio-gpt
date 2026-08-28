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
  | {
      type: 'tool_use';
      id: string;
      name: string;
      input: unknown;
      /**
       * The streamed argument JSON did not parse — the model hit its output
       * limit mid-tool-use. `input` is meaningless; the loop must not dispatch.
       */
      argsTruncated?: boolean;
    }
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

/** A tool_use the model requested this turn. */
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** Arguments were cut off mid-stream; see ProviderEvent.argsTruncated. */
  argsTruncated?: boolean;
}

/** A tool result to feed back to the model. */
export interface ToolResult {
  id: string; // pairs with ToolCall.id
  content: string; // JSON-serialised tool output
  isError: boolean;
}

export interface AgentProvider {
  readonly name: string;
  stream(opts: StreamOptions): AsyncIterable<ProviderEvent>;

  // Guard 4 — message assembly stays in the adapter so the loop is provider
  // agnostic and every appended message is in the provider's exact shape.
  assistantMessage(text: string, toolCalls: ToolCall[]): ProviderMessage;
  toolResultMessage(results: ToolResult[]): ProviderMessage;
}

export const AGENT_PROVIDER = Symbol('AGENT_PROVIDER');

export type LlmProviderName = 'anthropic' | 'bedrock' | 'stub';

/**
 * The provider this environment will actually use, including the keyless
 * fail-soft to the stub. Shared by the Nest factory and the eval harness: the
 * harness gates a run against the previous baseline *for the same provider*, so
 * a second copy of this rule would silently compare Bedrock runs to stub ones.
 */
export function resolveLlmProviderName(): LlmProviderName {
  const choice = process.env.LLM_PROVIDER ?? 'anthropic';
  if (choice === 'stub') return 'stub';
  // Bedrock credentials resolve asynchronously through the AWS provider chain,
  // so there is nothing to fail soft on — an explicit choice is honoured.
  if (choice === 'bedrock') return 'bedrock';
  return process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'stub';
}
