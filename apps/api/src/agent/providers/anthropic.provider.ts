import Anthropic from '@anthropic-ai/sdk';
import { Injectable } from '@nestjs/common';
import type {
  AgentProvider,
  ProviderEvent,
  ProviderMessage,
  StreamOptions,
  ToolCall,
  ToolResult,
} from './provider.interface';

@Injectable()
export class AnthropicProvider implements AgentProvider {
  readonly name = 'anthropic';
  private readonly client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
  });
  private readonly model = process.env.LLM_MODEL ?? 'claude-sonnet-5';

  async *stream(opts: StreamOptions): AsyncIterable<ProviderEvent> {
    const stream = this.client.messages.stream({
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
            yield {
              type: 'tool_use',
              id: block.id,
              name: block.name,
              input: block.json ? JSON.parse(block.json) : {},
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
