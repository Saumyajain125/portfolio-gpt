import { AgentService, MAX_ITERATIONS } from './agent.service';
import type { AgentEmitter } from './agent.types';
import type {
  AgentProvider,
  ProviderEvent,
  ProviderMessage,
  StreamOptions,
  ToolCall,
  ToolResult,
} from './providers/provider.interface';
import type { ToolRegistry } from '../tools/tool-registry.service';

const fakeLogger = { warn: () => {}, error: () => {}, log: () => {} } as never;

type Turn =
  | { kind: 'tool'; calls: { name: string; input: unknown }[] }
  | { kind: 'text'; text: string }
  /** Model hit its output limit mid-tool_use: args never finished streaming. */
  | { kind: 'truncated'; name: string };

/** A provider whose turns are scripted, so the loop is tested without a model. */
class ScriptedProvider implements AgentProvider {
  readonly name = 'scripted';
  private turn = 0;
  constructor(private readonly turns: Turn[]) {}

  async *stream(opts: StreamOptions): AsyncIterable<ProviderEvent> {
    // If no tools are offered (forced-answer pass), always answer.
    const turn = opts.tools?.length
      ? this.turns[Math.min(this.turn, this.turns.length - 1)]
      : ({ kind: 'text', text: 'forced answer' } as Turn);
    this.turn++;

    if (turn.kind === 'text') {
      yield { type: 'text_delta', text: turn.text };
      yield { type: 'message_end', stopReason: 'end_turn', usage: { inputTokens: 5, outputTokens: 3 } };
      return;
    }
    if (turn.kind === 'truncated') {
      yield {
        type: 'tool_use',
        id: `t${this.turn}_${turn.name}`,
        name: turn.name,
        input: {},
        argsTruncated: true,
      };
      yield { type: 'message_end', stopReason: 'max_tokens', usage: { inputTokens: 5, outputTokens: 3 } };
      return;
    }
    for (const c of turn.calls) {
      yield { type: 'tool_use', id: `t${this.turn}_${c.name}`, name: c.name, input: c.input };
    }
    yield { type: 'message_end', stopReason: 'tool_use', usage: { inputTokens: 5, outputTokens: 3 } };
  }

  assistantMessage(text: string, toolCalls: ToolCall[]): ProviderMessage {
    const content: unknown[] = [];
    if (text.trim()) content.push({ type: 'text', text });
    for (const tc of toolCalls) content.push({ type: 'tool_use', ...tc });
    return { role: 'assistant', content };
  }
  toolResultMessage(results: ToolResult[]): ProviderMessage {
    return { role: 'user', content: results.map((r) => ({ type: 'tool_result', ...r })) };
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

describe('AgentService loop', () => {
  it('calls a tool then streams the final answer (happy path)', async () => {
    const provider = new ScriptedProvider([
      { kind: 'tool', calls: [{ name: 'get_holdings', input: {} }] },
      { kind: 'text', text: 'You hold 3 funds worth ₹1,02,352.84.' },
    ]);
    const dispatched: { name: string; userId: string }[] = [];
    const registry = {
      specs: () => [{ name: 'get_holdings', description: '', inputSchema: {} }],
      dispatch: async (name: string, _args: unknown, ctx: { userId: string }) => {
        dispatched.push({ name, userId: ctx.userId });
        return { ok: true, result: { total_value: 102352.84 } };
      },
    } as unknown as ToolRegistry;
    const svc = new AgentService(provider, registry, fakeLogger);
    const c = collector();

    const result = await svc.run({
      userId: 'user-1',
      conversationId: 'conv-1',
      traceId: 'trace-1',
      question: 'What do I hold?',
      history: [],
      asOf: '2024-03-31',
      emitter: c.emitter,
    });

    expect(dispatched).toEqual([{ name: 'get_holdings', userId: 'user-1' }]); // Guard 2
    expect(c.starts[0].name).toBe('get_holdings');
    expect(c.ends[0].ok).toBe(true);
    expect(result.finalText).toContain('₹1,02,352.84');
    expect(result.iterations).toBe(1);
    // turn messages: user → assistant(tool_use) → user(tool_result) → assistant(final)
    expect(result.turnMessages.map((m) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(result.toolCalls).toHaveLength(1);
  });

  it('enforces the iteration cap and still terminates (Guard 3)', async () => {
    // Provider always asks for another tool; the loop must force an answer.
    const provider = new ScriptedProvider([
      { kind: 'tool', calls: [{ name: 'get_holdings', input: {} }] },
    ]);
    const registry = {
      specs: () => [{ name: 'get_holdings', description: '', inputSchema: {} }],
      dispatch: async () => ({ ok: true, result: {} }),
    } as unknown as ToolRegistry;
    const svc = new AgentService(provider, registry, fakeLogger);
    const c = collector();

    const result = await svc.run({
      userId: 'u',
      conversationId: 'conv-1',
      traceId: 'trace-1',
      question: 'loop forever?',
      history: [],
      asOf: null,
      emitter: c.emitter,
    });

    expect(result.iterations).toBe(MAX_ITERATIONS);
    expect(result.finalText).toBe('forced answer');
    expect(c.starts).toHaveLength(MAX_ITERATIONS); // one tool call per iteration
  });

  it('feeds a failed tool result back without throwing (Guard 1 surface)', async () => {
    const provider = new ScriptedProvider([
      { kind: 'tool', calls: [{ name: 'get_holdings', input: { bad: 1 } }] },
      { kind: 'text', text: 'recovered' },
    ]);
    const registry = {
      specs: () => [{ name: 'get_holdings', description: '', inputSchema: {} }],
      dispatch: async () => ({
        ok: false,
        errorCode: 'INVALID_ARGS',
        result: { error: 'Invalid arguments.' },
      }),
    } as unknown as ToolRegistry;
    const svc = new AgentService(provider, registry, fakeLogger);
    const c = collector();

    const result = await svc.run({
      userId: 'u',
      conversationId: 'conv-1',
      traceId: 'trace-1',
      question: 'x',
      history: [],
      asOf: null,
      emitter: c.emitter,
    });

    expect(c.ends[0].ok).toBe(false);
    expect(result.finalText).toBe('recovered');
    expect(result.toolCalls[0].ok).toBe(false);
    expect(result.toolCalls[0].errorCode).toBe('INVALID_ARGS');
  });

  /**
   * Truncated tool args used to throw out of the provider's async generator
   * (JSON.parse on a partial body), which killed the whole turn. They must
   * instead become a tool error the model can retry from — and must never reach
   * a handler, since `{}` is schema-valid for tools whose args are all optional
   * and would answer a different question than the one asked.
   */
  it('does not dispatch a tool whose arguments were truncated', async () => {
    const provider = new ScriptedProvider([
      { kind: 'truncated', name: 'get_holdings' },
      { kind: 'text', text: 'recovered after truncation' },
    ]);
    let dispatchCount = 0;
    const registry = {
      specs: () => [{ name: 'get_holdings', description: '', inputSchema: {} }],
      dispatch: async () => {
        dispatchCount++;
        return { ok: true, result: {} };
      },
    } as unknown as ToolRegistry;
    const svc = new AgentService(provider, registry, fakeLogger);
    const c = collector();

    const result = await svc.run({
      userId: 'u',
      conversationId: 'conv-1',
      traceId: 'trace-1',
      question: 'x',
      history: [],
      asOf: null,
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
    const provider = new ScriptedProvider([
      { kind: 'tool', calls: [{ name: 'get_holdings', input: {} }] },
    ]);
    const registry = {
      specs: () => [{ name: 'get_holdings', description: '', inputSchema: {} }],
      dispatch: async () => {
        // Abort part-way, as a browser tab closing mid-run would.
        if (++dispatchCount === 2) abort.abort();
        return { ok: true, result: {} };
      },
    } as unknown as ToolRegistry;
    const svc = new AgentService(provider, registry, fakeLogger);
    const c = collector();

    const result = await svc.run({
      userId: 'u',
      conversationId: 'conv-1',
      traceId: 'trace-1',
      question: 'x',
      history: [],
      asOf: null,
      emitter: c.emitter,
      signal: abort.signal,
    });

    expect(result.aborted).toBe(true);
    // Without the abort check this would run to the MAX_ITERATIONS cap.
    expect(result.iterations).toBe(2);
    expect(dispatchCount).toBe(2);
  });
});
