import {
  AnthropicShapeProvider,
  type MessagesResource,
} from './anthropic-shape.provider';
import type { ProviderEvent } from './provider.interface';

/** Minimal stand-in for the SDK's MessageStream: async-iterable + finalMessage. */
function fakeStream(events: unknown[], stopReason: string) {
  return {
    async *[Symbol.asyncIterator]() {
      for (const e of events) yield e;
    },
    finalMessage: async () => ({
      stop_reason: stopReason,
      usage: { input_tokens: 1, output_tokens: 2 },
    }),
  };
}

class FakeProvider extends AnthropicShapeProvider {
  readonly name = 'fake';
  protected readonly model = 'claude-sonnet-5';
  constructor(private readonly events: unknown[], private readonly stop = 'end_turn') {
    super();
  }
  protected get messages(): MessagesResource {
    return { stream: () => fakeStream(this.events, this.stop) } as never;
  }
}

async function drain(p: AnthropicShapeProvider): Promise<ProviderEvent[]> {
  const out: ProviderEvent[] = [];
  for await (const e of p.stream({ system: '', messages: [] })) out.push(e);
  return out;
}

describe('AnthropicShapeProvider stream normalisation', () => {
  it('assembles tool_use input from streamed json deltas', async () => {
    const events = [
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_1', name: 'get_holdings' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"as_of":' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '"2024-03-31"}' } },
      { type: 'content_block_stop', index: 0 },
    ];
    const [ev] = await drain(new FakeProvider(events, 'tool_use'));
    expect(ev).toMatchObject({
      type: 'tool_use',
      name: 'get_holdings',
      input: { as_of: '2024-03-31' },
      argsTruncated: false,
    });
  });

  /**
   * Hitting max_tokens mid-tool_use leaves partial_json unparseable. This used to
   * throw out of the async generator, taking the whole turn down with it; the
   * loop must instead receive a flag it can turn into a retryable tool error.
   */
  it('flags truncated tool arguments instead of throwing', async () => {
    const events = [
      { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'tu_1', name: 'get_holdings' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: '{"as_of":"2024-' } },
      { type: 'content_block_stop', index: 0 },
    ];

    const events2 = [...events];
    await expect(drain(new FakeProvider(events2, 'max_tokens'))).resolves.toBeDefined();

    const [ev, end] = await drain(new FakeProvider(events, 'max_tokens'));
    expect(ev).toMatchObject({ type: 'tool_use', argsTruncated: true });
    expect(end).toMatchObject({ type: 'message_end', stopReason: 'max_tokens' });
  });

  it('streams text deltas through unchanged', async () => {
    const events = [
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hello ' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'world' } },
    ];
    const evs = await drain(new FakeProvider(events));
    expect(evs.filter((e) => e.type === 'text_delta')).toHaveLength(2);
    expect(evs.at(-1)).toMatchObject({ type: 'message_end', stopReason: 'end_turn' });
  });
});
