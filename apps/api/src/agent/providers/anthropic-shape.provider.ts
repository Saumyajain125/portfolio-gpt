import type Anthropic from '@anthropic-ai/sdk';
import type {
  AgentProvider,
  ProviderEvent,
  ProviderMessage,
  StreamOptions,
  ToolCall,
  ToolResult,
} from './provider.interface';

/** The `messages` resource — identical on the first-party and Bedrock clients. */
export type MessagesResource = Anthropic['messages'];

/**
 * Everything that is Messages-API *shape* rather than Messages-API *transport*:
 * stream-event normalisation and provider-shape message assembly (guard 4).
 *
 * The first-party client (`@anthropic-ai/sdk`) and the Bedrock Mantle client
 * (`@anthropic-ai/bedrock-sdk`) expose the same `messages` resource, so the two
 * concrete providers differ only in how the client is constructed and how model
 * ids are spelled. Keeping the loop-facing logic here means a Bedrock switch
 * cannot silently drift from the direct-API behaviour the eval harness measures.
 */
export abstract class AnthropicShapeProvider implements AgentProvider {
  abstract readonly name: string;
  /**
   * Client `messages` resource, supplied by the concrete provider. This is a
   * getter, not a field: every provider class is instantiated by Nest whether or
   * not it is the selected one, and client construction can throw on missing
   * config (the Bedrock client throws without a region). Concrete providers
   * memoise so the client is still built at most once, on first use.
   */
  protected abstract get messages(): MessagesResource;
  /** Model id in this transport's spelling (Bedrock prefixes `anthropic.`). */
  protected abstract readonly model: string;

  async *stream(opts: StreamOptions): AsyncIterable<ProviderEvent> {
    const stream = this.messages.stream({
      model: this.model,
      max_tokens: opts.maxTokens ?? 1024,
      system: opts.system,
      messages: opts.messages as Anthropic.MessageParam[],
      tools: opts.tools?.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
      })),
    });

    // Accumulate tool_use input across input_json_delta events per block index.
    const toolBlocks = new Map<number, { id: string; name: string; json: string }>();

    for await (const event of stream) {
      switch (event.type) {
        case 'content_block_start':
          if (event.content_block.type === 'tool_use') {
            toolBlocks.set(event.index, {
              id: event.content_block.id,
              name: event.content_block.name,
              json: '',
            });
          }
          break;
        case 'content_block_delta':
          if (event.delta.type === 'text_delta') {
            yield { type: 'text_delta', text: event.delta.text };
          } else if (event.delta.type === 'input_json_delta') {
            const block = toolBlocks.get(event.index);
            if (block) block.json += event.delta.partial_json;
          }
          break;
        case 'content_block_stop': {
          const block = toolBlocks.get(event.index);
          if (block) {
            // Hitting max_tokens mid-tool_use leaves partial_json truncated.
            // Parsing it throws, and throwing here escapes the async generator
            // and kills the whole turn — so surface it as a flag the loop can
            // turn into a correctable tool error instead.
            let input: unknown = {};
            let argsTruncated = false;
            if (block.json) {
              try {
                input = JSON.parse(block.json);
              } catch {
                argsTruncated = true;
              }
            }
            yield {
              type: 'tool_use',
              id: block.id,
              name: block.name,
              input,
              argsTruncated,
            };
            toolBlocks.delete(event.index);
          }
          break;
        }
      }
    }

    const final = await stream.finalMessage();
    yield {
      type: 'message_end',
      stopReason:
        final.stop_reason === 'tool_use'
          ? 'tool_use'
          : final.stop_reason === 'max_tokens'
            ? 'max_tokens'
            : 'end_turn',
      usage: {
        inputTokens: final.usage.input_tokens,
        outputTokens: final.usage.output_tokens,
      },
    };
  }

  /** Assistant turn as Anthropic content blocks (text first, then tool_use). */
  assistantMessage(text: string, toolCalls: ToolCall[]): ProviderMessage {
    const content: Anthropic.ContentBlockParam[] = [];
    if (text.trim()) content.push({ type: 'text', text });
    for (const tc of toolCalls) {
      content.push({
        type: 'tool_use',
        id: tc.id,
        name: tc.name,
        input: tc.input as Record<string, unknown>,
      });
    }
    return { role: 'assistant', content };
  }

  /** Tool results go in a user message, each paired to its tool_use by id. */
  toolResultMessage(results: ToolResult[]): ProviderMessage {
    const content: Anthropic.ToolResultBlockParam[] = results.map((r) => ({
      type: 'tool_result',
      tool_use_id: r.id,
      content: r.content,
      is_error: r.isError,
    }));
    return { role: 'user', content };
  }
}
