import type { ProviderMessage } from './providers/provider.interface';

/** Sink for streaming events — HTTP SSE in prod, a collector in tests. */
export interface AgentEmitter {
  token(text: string): void;
  toolStart(id: string, name: string, args: unknown): void;
  toolEnd(id: string, ms: number, ok: boolean): void;
  citation(docId: string, page: number | null, chunkId: string): void;
}

export interface ToolCallRecord {
  seq: number;
  name: string;
  args: unknown;
  ok: boolean;
  errorCode?: string;
  latencyMs: number;
  resultBytes: number;
}

export interface AgentRunResult {
  finalText: string;
  /** The client went away mid-run and the loop stopped early. */
  aborted?: boolean;
  /** Provider-format messages appended this turn (user question → final answer). */
  turnMessages: ProviderMessage[];
  toolCalls: ToolCallRecord[];
  /** Raw tool result payloads this turn — for provenance/faithfulness checks. */
  toolResults: string[];
  iterations: number;
  inputTokens: number;
  outputTokens: number;
}

export interface AgentRunOptions {
  userId: string;
  conversationId: string;
  /** Request correlation id, threaded into the tool context for trace/security logs. */
  traceId: string;
  question: string;
  /** Prior provider-format messages (already trimmed to the last N turns). */
  history: ProviderMessage[];
  asOf: string | null;
  emitter: AgentEmitter;
  /**
   * Aborted when the SSE client disconnects. Without it a user who closes the
   * tab still pays for every remaining iteration — the loop would keep calling
   * the model and running tools with nowhere to stream the result.
   */
  signal?: AbortSignal;
}
