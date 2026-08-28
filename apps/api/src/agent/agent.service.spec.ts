import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from '@langchain/core/language_models/chat_models';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import type { Runnable } from '@langchain/core/runnables';
import { AgentService, MAX_ITERATIONS } from './agent.service';
import type { AgentEmitter } from './agent.types';
import type { ToolRegistry } from '../tools/tool-registry.service';

const fakeLogger = { warn: () => {}, error: () => {}, log: () => {} } as never;

type Turn =
  | { kind: 'tool'; calls: { name: string; args: unknown }[] }
  | { kind: 'text'; text: string }
  /** Model hit its output limit mid-tool call: args never finished streaming. */
  | { kind: 'truncated'; name: string };

/**
 * A chat model whose turns are scripted, so the graph is tested without a model.
 * Turn state is shared across the instances `bindTools` returns — LangGraph
 * rebinds on every model call, so per-instance state would reset each pass.
 */
class ScriptedModel extends BaseChatModel {
  constructor(
    private readonly turns: Turn[],
    private readonly state = { turn: 0 },
    private readonly toolsOffered = false,
  ) {
    super({});
  }

  _llmType(): string {
    return 'scripted';
  }

  override bindTools(
    tools: BindToolsInput[],
  ): Runnable<BaseMessage[], AIMessageChunk, BaseChatModelCallOptions> {
    return new ScriptedModel(this.turns, this.state, tools.length > 0) as never;
  }

  async _generate(): Promise<ChatResult> {
    const m = this.next();
    return { generations: [{ text: '', message: m }] };
  }

  async *_streamResponseChunks(): AsyncGenerator<ChatGenerationChunk> {
    const turn = this.peek();

    // Truncation as a provider actually emits it: a partial argument body plus
    // stop_reason=max_tokens. LangChain repairs the JSON into a valid-looking
    // tool_call, so the stop reason is the only reliable signal.
    if (turn.kind === 'truncated') {
      this.state.turn++;
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({
          content: '',
          tool_call_chunks: [
            { id: 'trunc_1', name: turn.name, args: '{"as_of":"2024-', index: 0 },
          ],
          response_metadata: { stop_reason: 'max_tokens' },
          usage_metadata: { input_tokens: 5, output_tokens: 3, total_tokens: 8 },
        }),
      });
      return;
    }

    const message = this.next();
    yield new ChatGenerationChunk({
      text: typeof message.content === 'string' ? message.content : '',
      message: new AIMessageChunk({
        content: message.content,
        tool_calls: message.tool_calls ?? [],
        response_metadata: { stop_reason: 'end_turn' },
        usage_metadata: { input_tokens: 5, output_tokens: 3, total_tokens: 8 },
      }),
    });
  }

  /** The turn that `next()` will consume, without consuming it. */
  private peek(): Turn {
    if (!this.toolsOffered) return { kind: 'text', text: 'forced answer' };
    return this.turns[Math.min(this.state.turn, this.turns.length - 1)];
  }

  private next(): AIMessage {
    // No tools offered (forced-answer pass) → always answer.
    if (!this.toolsOffered) return new AIMessage('forced answer');

    const turn = this.turns[Math.min(this.state.turn, this.turns.length - 1)];
    this.state.turn++;

    if (turn.kind === 'text') return new AIMessage(turn.text);
    return new AIMessage({
      content: '',
      tool_calls: turn.calls.map((c, i) => ({
        id: `t${this.state.turn}_${i}`,
        name: c.name,
        args: c.args as Record<string, unknown>,
      })),
    });
  }
}

function collector() {
  const tokens: string[] = [];
  const starts: { name: string; args: unknown }[] = [];
  const ends: { ok: boolean }[] = [];
  const citations: { docId: string; chunkId: string }[] = [];
  const emitter: AgentEmitter = {
    token: (t) => tokens.push(t),
    toolStart: (_id, name, args) => starts.push({ name, args }),
    toolEnd: (_id, _ms, ok) => ends.push({ ok }),
    citation: (docId, _page, chunkId) => citations.push({ docId, chunkId }),
  };
  return { tokens, starts, ends, citations, emitter };
}

const registryOf = (dispatch: ToolRegistry['dispatch']) =>
  ({
    specs: () => [{ name: 'get_holdings', description: '', inputSchema: {} }],
    dispatch,
  }) as unknown as ToolRegistry;

const runOpts = (extra: Partial<Parameters<AgentService['run']>[0]> = {}) => ({
  userId: 'user-1',
  conversationId: 'conv-1',
  traceId: 'trace-1',
  question: 'What do I hold?',
  history: [],
  asOf: '2024-03-31',
  ...extra,
});

describe('AgentService graph', () => {
  it('calls a tool then streams the final answer (happy path)', async () => {
    const model = new ScriptedModel([
      { kind: 'tool', calls: [{ name: 'get_holdings', args: {} }] },
      { kind: 'text', text: 'You hold 3 funds worth ₹1,02,352.84.' },
    ]);
    const dispatched: { name: string; userId: string }[] = [];
    const registry = registryOf((async (name, _args, ctx) => {
      dispatched.push({ name, userId: ctx.userId });
      return { ok: true, result: { total_value: 102352.84 } };
    }) as ToolRegistry['dispatch']);
    const c = collector();

    const result = await new AgentService(model, registry, fakeLogger).run({
      ...runOpts(),
      emitter: c.emitter,
    });

    // Guard 2: the handler saw the session userId, not a model-supplied one.
    expect(dispatched).toEqual([{ name: 'get_holdings', userId: 'user-1' }]);
    expect(c.starts[0].name).toBe('get_holdings');
    expect(c.ends[0].ok).toBe(true);
    expect(result.finalText).toContain('₹1,02,352.84');
    expect(result.iterations).toBe(1);
    // question → assistant(tool_call) → tool result → assistant(final)
    expect(result.turnMessages.map((m) => m.getType())).toEqual([
      'human',
      'ai',
      'tool',
      'ai',
    ]);
    expect(result.toolCalls).toHaveLength(1);
  });

  it('enforces the iteration cap and still terminates (Guard 3)', async () => {
    // The model always asks for another tool; the graph must force an answer.
    const model = new ScriptedModel([
      { kind: 'tool', calls: [{ name: 'get_holdings', args: {} }] },
    ]);
    const registry = registryOf((async () => ({ ok: true, result: {} })) as ToolRegistry['dispatch']);
    const c = collector();

    const result = await new AgentService(model, registry, fakeLogger).run({
      ...runOpts({ question: 'loop forever?', asOf: null }),
      emitter: c.emitter,
    });

    expect(result.iterations).toBe(MAX_ITERATIONS);
    expect(result.finalText).toBe('forced answer');
    expect(c.starts).toHaveLength(MAX_ITERATIONS);
  });

  it('feeds a failed tool result back without throwing (Guard 1 surface)', async () => {
    const model = new ScriptedModel([
      { kind: 'tool', calls: [{ name: 'get_holdings', args: { bad: 1 } }] },
      { kind: 'text', text: 'recovered' },
    ]);
    const registry = registryOf((async () => ({
      ok: false,
      errorCode: 'INVALID_ARGS' as const,
      result: { error: 'Invalid arguments.' },
    })) as ToolRegistry['dispatch']);
    const c = collector();

    const result = await new AgentService(model, registry, fakeLogger).run({
      ...runOpts({ question: 'x', asOf: null }),
      emitter: c.emitter,
    });

    expect(c.ends[0].ok).toBe(false);
    expect(result.finalText).toBe('recovered');
    expect(result.toolCalls[0].ok).toBe(false);
    expect(result.toolCalls[0].errorCode).toBe('INVALID_ARGS');
  });

  /**
   * LangChain surfaces arguments that never finished streaming as
   * `invalid_tool_calls` rather than dropping them. They must not reach a
   * handler: `{}` is schema-valid for tools whose arguments are all optional, so
   * dispatching one would answer a different question than the model asked.
   */
  it('does not dispatch a tool whose arguments were truncated', async () => {
    const model = new ScriptedModel([
      { kind: 'truncated', name: 'get_holdings' },
      { kind: 'text', text: 'recovered after truncation' },
    ]);
    let dispatchCount = 0;
    const registry = registryOf((async () => {
      dispatchCount++;
      return { ok: true, result: {} };
    }) as ToolRegistry['dispatch']);
    const c = collector();

    const result = await new AgentService(model, registry, fakeLogger).run({
      ...runOpts({ question: 'x', asOf: null }),
      emitter: c.emitter,
    });

    expect(dispatchCount).toBe(0);
    expect(c.ends[0].ok).toBe(false);
    expect(result.toolCalls[0].errorCode).toBe('INVALID_ARGS');
    expect(result.finalText).toBe('recovered after truncation');
  });

  it('stops early when the client disconnects', async () => {
    const abort = new AbortController();
    let dispatchCount = 0;
    const model = new ScriptedModel([
      { kind: 'tool', calls: [{ name: 'get_holdings', args: {} }] },
    ]);
    const registry = registryOf((async () => {
      // Abort part-way, as a browser tab closing mid-run would.
      if (++dispatchCount === 2) abort.abort();
      return { ok: true, result: {} };
    }) as ToolRegistry['dispatch']);
    const c = collector();

    const result = await new AgentService(model, registry, fakeLogger).run({
      ...runOpts({ question: 'x', asOf: null }),
      emitter: c.emitter,
      signal: abort.signal,
    });

    expect(result.aborted).toBe(true);
    // Without the abort check this would run to the MAX_ITERATIONS cap.
    expect(result.iterations).toBe(2);
    expect(dispatchCount).toBe(2);
  });
});
