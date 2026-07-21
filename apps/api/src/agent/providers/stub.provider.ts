import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  AgentProvider,
  ProviderEvent,
  ProviderMessage,
  StreamOptions,
  ToolCall,
  ToolResult,
} from './provider.interface';

/**
 * Dev/test provider: no API key or network needed. It does minimal keyword →
 * tool routing so the full agent loop (tool call → DB → tool result → answer)
 * is demonstrable keyless. Not a real model — flip LLM_PROVIDER=anthropic for
 * genuine reasoning. Selected when LLM_PROVIDER=stub or no key is set.
 */
@Injectable()
export class StubProvider implements AgentProvider {
  readonly name = 'stub';

  async *stream(opts: StreamOptions): AsyncIterable<ProviderEvent> {
    const last = opts.messages.at(-1);
    const afterToolResult = last?.role === 'user' && Array.isArray(last.content);

    // Second pass: a tool already ran this turn — echo its (real) result. The
    // model would phrase this in prose; the stub just surfaces the numbers so
    // the keyless demo shows genuine tool output.
    if (afterToolResult) {
      const payload = this.lastToolResult(last!);
      yield* this.emitText(
        `[stub] Tool result: ${payload}. (Set ANTHROPIC_API_KEY + ` +
          'LLM_PROVIDER=anthropic for a written answer.)',
      );
      yield this.end('end_turn');
      return;
    }

    const question = this.lastUserText(opts.messages).toLowerCase();

    // Refusal path — advice/prediction questions get no tool call.
    if (/\bshould i\b|\bwill\b|predict|recommend|advice|buy or sell|good investment|worth (buying|investing)|good (fund|choice)|is .+ a good/.test(question)) {
      yield* this.emitText(
        "[stub] I can't give investment advice or predictions. I can analyse " +
          'what you hold, your returns, and your allocation instead.',
      );
      yield this.end('end_turn');
      return;
    }

    // No tools offered (forced-answer pass) → just answer.
    if (!opts.tools?.length) {
      yield* this.emitText('[stub] Final answer from gathered facts.');
      yield this.end('end_turn');
      return;
    }

    const { name, input } = this.route(question);
    yield { type: 'tool_use', id: `stub_${randomUUID().slice(0, 8)}`, name, input };
    yield this.end('tool_use');
  }

  private route(q: string): { name: string; input: Record<string, unknown> } {
    if (/expense ratio|benchmark|mandate|factsheet|document|what does|invest in|objective|lock[- ]?in|who (manages|runs)|manager|index.*(track|benchmark)/.test(q)) {
      return { name: 'search_documents', input: { query: q } };
    }
    if (/xirr|return|how (have|did) i|performance/.test(q)) {
      return { name: 'calculate_xirr', input: { scope: 'portfolio' } };
    }
    if (/allocat|exposure|concentrat|diversif|small[- ]?cap|large[- ]?cap|multi[- ]?cap|equity|debt|split|percentage|% of/.test(q)) {
      // market_cap for cap-tier questions, category for equity/debt questions.
      const gb = /small[- ]?cap|large[- ]?cap|mid[- ]?cap|multi[- ]?cap/.test(q)
        ? 'market_cap'
        : 'category';
      return { name: 'get_asset_allocation', input: { group_by: gb } };
    }
    if (/transaction|sip|invested|ledger/.test(q)) {
      return { name: 'get_transactions', input: {} };
    }
    return { name: 'get_holdings', input: {} };
  }

  private lastToolResult(message: ProviderMessage): string {
    if (!Array.isArray(message.content)) return 'none';
    const block = message.content.find(
      (b: unknown): b is { content: string } =>
        typeof b === 'object' && b !== null && 'type' in b &&
        (b as { type: string }).type === 'tool_result',
    );
    return block ? block.content : 'none';
  }

  private lastUserText(messages: ProviderMessage[]): string {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === 'user' && typeof m.content === 'string') return m.content;
    }
    return '';
  }

  private async *emitText(text: string): AsyncIterable<ProviderEvent> {
    for (const word of text.split(/(?<= )/)) {
      await new Promise((r) => setTimeout(r, 8));
      yield { type: 'text_delta', text: word };
    }
  }

  private end(stopReason: 'end_turn' | 'tool_use'): ProviderEvent {
    return { type: 'message_end', stopReason, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  assistantMessage(text: string, toolCalls: ToolCall[]): ProviderMessage {
    const content: unknown[] = [];
    if (text.trim()) content.push({ type: 'text', text });
    for (const tc of toolCalls) {
      content.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.input });
    }
    return { role: 'assistant', content };
  }

  toolResultMessage(results: ToolResult[]): ProviderMessage {
    return {
      role: 'user',
      content: results.map((r) => ({
        type: 'tool_result',
        tool_use_id: r.id,
        content: r.content,
        is_error: r.isError,
      })),
    };
  }
}
