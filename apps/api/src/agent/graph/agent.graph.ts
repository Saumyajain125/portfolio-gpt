import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  AIMessage,
  AIMessageChunk,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import type { ToolRegistry } from '../../tools/tool-registry.service';
import type { ToolContext } from '../../tools/tool.types';
import type { AgentEmitter, ToolCallRecord } from '../agent.types';
import type { PiiRedactor } from '../../guardrails/pii';
import type { ThinkingFilter } from '../../guardrails/thinking';

/** Guard 3 — max tool round-trips per question before a forced answer (FR-14). */
export const MAX_ITERATIONS = 8;

export interface GraphDeps {
  model: BaseChatModel;
  tools: ToolRegistry;
  ctx: ToolContext;
  emitter: AgentEmitter;
  redactor: PiiRedactor;
  thinking: ThinkingFilter;
  system: string;
  signal?: AbortSignal;
}

/**
 * Graph state. `messages` accumulates by concatenation, everything else is
 * replaced — the counters are written by exactly one node each.
 */
export const AgentState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: (a, b) => a.concat(b),
    default: () => [],
  }),
  iterations: Annotation<number>({ reducer: (_, b) => b, default: () => 0 }),
  toolCalls: Annotation<ToolCallRecord[]>({
    reducer: (a, b) => a.concat(b),
    default: () => [],
  }),
  toolResults: Annotation<string[]>({
    reducer: (a, b) => a.concat(b),
    default: () => [],
  }),
  inputTokens: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  outputTokens: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  aborted: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
  /**
   * The last model turn stopped at its output limit, so any tool arguments it
   * produced are incomplete. LangChain's partial-JSON parser *repairs* truncated
   * arguments into plausible-looking values (`'{"as_of":"2024-'` becomes
   * `{as_of: "2024-"}`) and files them under tool_calls rather than
   * invalid_tool_calls — so the only reliable signal that a call is unusable is
   * the stop reason, not the shape of the parsed arguments.
   */
  argsTruncated: Annotation<boolean>({ reducer: (_, b) => b, default: () => false }),
});

export type AgentStateType = typeof AgentState.State;

/**
 * The agent loop as a LangGraph state machine (AD-24, superseding AD-1).
 *
 * The graph owns control flow; it does **not** own the guards. Argument
 * validation and ownership scoping stay in `ToolRegistry.dispatch`, called here
 * with a `ctx` bound from the session — never from model-supplied arguments
 * (FR-13). LangGraph's prebuilt ToolNode is deliberately not used: it executes
 * tools straight from the model's arguments, which would put the scoping
 * predicate inside the model's reach.
 */
export function buildAgentGraph(deps: GraphDeps) {
  const specs = deps.tools.specs();
  const toolDefs = specs.map((s) => ({
    name: s.name,
    description: s.description,
    schema: s.inputSchema,
  }));

  /** Call the model, streaming tokens out through the redactor as they arrive. */
  async function callModel(state: AgentStateType): Promise<Partial<AgentStateType>> {
    // Guard 3: past the cap, the model is called with no tools at all, so it has
    // no option but to answer from what it already gathered.
    const offerTools = state.iterations < MAX_ITERATIONS;
    const model = offerTools ? deps.model.bindTools!(toolDefs) : deps.model;

    let acc: AIMessageChunk | undefined;
    try {
      // The signal is passed down so an abort cancels the in-flight HTTP request
      // to the provider — stopping at the graph edge alone would still pay for a
      // call already on the wire.
      const stream = await model.stream(
        [{ role: 'system', content: deps.system } as never, ...state.messages],
        { signal: deps.signal },
      );

      for await (const chunk of stream) {
        acc = acc === undefined ? chunk : acc.concat(chunk);
        const text = textOf(chunk);
        if (text) {
          // Reasoning first, then PII: anything inside a thinking block is
          // dropped outright rather than redacted and shown.
          const visible = deps.thinking.push(text);
          if (visible) {
            const safe = deps.redactor.push(visible);
            if (safe) deps.emitter.token(safe);
          }
        }
      }
    } catch (err) {
      // LangChain raises on abort rather than closing the stream, so a
      // disconnect would otherwise escape as a failed turn. Any other error is
      // a genuine provider failure and must keep propagating.
      if (!deps.signal?.aborted) throw err;
      return { messages: [new AIMessage({ content: '' })], aborted: true };
    }

    const message = new AIMessage({
      content: acc?.content ?? '',
      tool_calls: acc?.tool_calls ?? [],
      // Arguments that never finished streaming (the model hit its output
      // limit) land here instead of tool_calls, with the partial text intact.
      invalid_tool_calls: acc?.invalid_tool_calls ?? [],
    });

    // Providers disagree on the key: the Messages API reports `stop_reason`,
    // Bedrock Converse `stopReason`, OpenAI-shaped models `finish_reason`.
    // Reading only one silently disables the truncation guard on the others.
    const meta = acc?.response_metadata ?? {};
    const stopReason = (meta.stop_reason ?? meta.stopReason ?? meta.finish_reason) as
      | string
      | undefined;

    return {
      messages: [message],
      // Converse spells the truncated stop reason `max_tokens`; the Messages API
      // uses the same word, so one comparison covers both.
      argsTruncated: stopReason === 'max_tokens',
      inputTokens: acc?.usage_metadata?.input_tokens ?? 0,
      outputTokens: acc?.usage_metadata?.output_tokens ?? 0,
    };
  }

  /** Dispatch every requested tool through the registry, with session scoping. */
  async function callTools(state: AgentStateType): Promise<Partial<AgentStateType>> {
    const last = state.messages.at(-1) as AIMessage;
    const messages: BaseMessage[] = [];
    const records: ToolCallRecord[] = [];
    const results: string[] = [];

    // A call whose arguments were cut off mid-stream must never reach a handler:
    // the parsed fragment is meaningless, and an empty object is schema-valid for
    // tools whose arguments are all optional, so it would silently answer a
    // different question than the model asked. It becomes a correctable error.
    const calls = [
      ...(last.tool_calls ?? []).map((c) => ({
        call: c,
        // Repaired-but-incomplete arguments look valid, so the stop reason from
        // the model turn is what marks them unusable.
        truncated: state.argsTruncated,
      })),
      ...(last.invalid_tool_calls ?? []).map((c) => ({
        call: { id: c.id, name: c.name ?? 'unknown', args: {} },
        truncated: true,
      })),
    ];

    for (const { call, truncated } of calls) {
      const id = call.id ?? '';
      deps.emitter.toolStart(id, call.name, call.args);
      const started = Date.now();
      const outcome = truncated
        ? {
            ok: false,
            errorCode: 'INVALID_ARGS' as const,
            result: {
              error:
                'Tool arguments were cut off before they finished streaming ' +
                '(output limit reached). Call the tool again with more concise arguments.',
            },
          }
        : await deps.tools.dispatch(call.name, call.args, deps.ctx);
      const latencyMs = Date.now() - started;
      deps.emitter.toolEnd(id, latencyMs, outcome.ok);

      // Retrieved chunks surface as citations (FR-16/FR-23).
      if (call.name === 'search_documents' && outcome.ok && Array.isArray(outcome.result)) {
        for (const chunk of outcome.result as {
          doc_id: string;
          page_no: number | null;
          chunk_id: string;
        }[]) {
          deps.emitter.citation(chunk.doc_id, chunk.page_no, chunk.chunk_id);
        }
      }

      const content = JSON.stringify(outcome.result);
      results.push(content);
      messages.push(
        new ToolMessage({ content, tool_call_id: id, status: outcome.ok ? 'success' : 'error' }),
      );
      records.push({
        seq: state.toolCalls.length + records.length,
        name: call.name,
        args: call.args,
        ok: outcome.ok,
        errorCode: outcome.errorCode,
        latencyMs,
        resultBytes: content.length,
      });
    }

    return {
      messages,
      toolCalls: records,
      toolResults: results,
      iterations: state.iterations + 1,
    };
  }

  function shouldContinue(state: AgentStateType): 'tools' | typeof END {
    // A closed connection ends the run: without this the graph keeps calling the
    // model with nowhere to stream, and the user still pays for it (Q-5).
    if (deps.signal?.aborted) return END;
    const last = state.messages.at(-1);
    if (!(last instanceof AIMessage)) return END;
    // Truncated calls route to the tools node too: they are answered there with
    // a retryable error, which is what lets the model correct itself. Ending the
    // turn instead would strand it with no answer and no explanation.
    const pending =
      (last.tool_calls?.length ?? 0) + (last.invalid_tool_calls?.length ?? 0);
    return pending > 0 ? 'tools' : END;
  }

  return new StateGraph(AgentState)
    .addNode('model', callModel)
    .addNode('tools', callTools)
    .addEdge(START, 'model')
    .addConditionalEdges('model', shouldContinue, { tools: 'tools', [END]: END })
    .addEdge('tools', 'model')
    .compile();
}

/**
 * Belt-and-braces against a cycle the iteration cap somehow misses: two nodes
 * per round trip, plus the forced-answer pass. Passed at invoke time — in
 * LangGraph 1.x `recursionLimit` is runtime config, not a compile option.
 */
export const RECURSION_LIMIT = MAX_ITERATIONS * 2 + 4;

export function textOf(message: { content: unknown }): string {
  const c = message.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c
    .map((b) => (typeof b === 'object' && b && 'text' in b ? String((b as { text: unknown }).text) : ''))
    .join('');
}
