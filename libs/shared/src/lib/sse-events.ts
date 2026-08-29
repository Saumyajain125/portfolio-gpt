/**
 * SSE event contract for POST /api/chat — normative shape in docs/API-SPEC.md.
 * The API emits these; the web client renders them. Do not drift from the spec.
 */

export type SseEventName =
  | 'token'
  | 'tool_start'
  | 'tool_end'
  | 'citation'
  | 'done'
  | 'error';

export interface TokenEvent {
  text: string;
}

export interface ToolStartEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface ToolEndEvent {
  id: string;
  ms: number;
  ok: boolean;
}

export interface CitationEvent {
  docId: string;
  page: number | null;
  chunkId: string;
}

export interface DoneEvent {
  conversationId: string;
  iterations: number;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export type ChatStreamErrorCode =
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_ERROR'
  /**
   * The provider rejected the request for a reason retrying cannot fix: a bad
   * or wrong-type API key, a model the account has no access to, a region
   * without the model. Distinct from PROVIDER_ERROR precisely so the client
   * stops offering "try again" for a fault only a config change resolves.
   */
  | 'PROVIDER_CONFIG'
  | 'RATE_LIMITED'
  | 'CONTEXT_OVERFLOW';

export interface ErrorEvent {
  code: ChatStreamErrorCode;
  retryable: boolean;
}

export type SseEventPayload = {
  token: TokenEvent;
  tool_start: ToolStartEvent;
  tool_end: ToolEndEvent;
  citation: CitationEvent;
  done: DoneEvent;
  error: ErrorEvent;
};

/** Discriminated union: narrowing on `event` narrows `data` to its payload. */
export type SseEvent = {
  [N in SseEventName]: { event: N; data: SseEventPayload[N] };
}[SseEventName];
