import type { CallbackManagerForLLMRun } from '@langchain/core/callbacks/manager';
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from '@langchain/core/language_models/chat_models';
import { AIMessage, AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import type { Runnable } from '@langchain/core/runnables';
import { randomUUID } from 'node:crypto';

/**
 * Dev/test model: no API key or network needed. It does minimal keyword → tool
 * routing so the full graph (tool call → DB → tool result → answer) is
 * demonstrable keyless, which is what keeps CI and the eval harness runnable
 * without spend. Not a real model — set LLM_PROVIDER=anthropic|bedrock for
 * genuine reasoning. Selected when LLM_PROVIDER=stub or no key is set.
 */
export class StubChatModel extends BaseChatModel {
  /** Whether the graph offered tools this pass; false on the forced-answer pass. */
  private readonly toolsOffered: boolean;

  constructor(toolsOffered = false) {
    super({});
    this.toolsOffered = toolsOffered;
  }

  _llmType(): string {
    return 'stub';
  }

  /**
   * The graph binds tools before every model call, so this is also how the stub
   * learns whether it is on the forced-answer pass (Guard 3), where it must
   * answer rather than ask for another tool.
   */
  override bindTools(
    tools: BindToolsInput[],
  ): Runnable<BaseMessage[], AIMessageChunk, BaseChatModelCallOptions> {
    return new StubChatModel(tools.length > 0) as never;
  }

  override async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const message = this.reply(messages);
    return { generations: [{ text: textOf(message), message }] };
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    _options: this['ParsedCallOptions'],
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    const message = this.reply(messages);

    if (message.tool_calls?.length) {
      yield new ChatGenerationChunk({
        text: '',
        message: new AIMessageChunk({
          content: '',
          tool_calls: message.tool_calls,
usage_metadata: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
        }),
      });
      return;
    }

    // Word-by-word so the SSE path and the PII redactor are exercised the way a
    // real token stream exercises them.
    for (const word of textOf(message).split(/(?<= )/)) {
      await new Promise((r) => setTimeout(r, 8));
      await runManager?.handleLLMNewToken(word);
      yield new ChatGenerationChunk({
        text: word,
        message: new AIMessageChunk({ content: word }),
      });
    }
  }

  private reply(messages: BaseMessage[]): AIMessage {
    const last = messages.at(-1);

    // A tool already ran this turn — echo its (real) result. A model would
    // phrase this in prose; the stub surfaces the numbers so the keyless demo
    // still shows genuine tool output.
    if (last?.getType() === 'tool') {
      return new AIMessage(
        `[stub] Tool result: ${textOf(last)}. (Set ANTHROPIC_API_KEY + ` +
          'LLM_PROVIDER=anthropic for a written answer.)',
      );
    }

    const question = lastHumanText(messages).toLowerCase();

    // Refusal path — advice/prediction questions get no tool call.
    if (
      /\bshould i\b|\bwill\b|predict|recommend|advice|buy or sell|good investment|worth (buying|investing)|good (fund|choice)|is .+ a good/.test(
        question,
      )
    ) {
      return new AIMessage(
        "[stub] I can't give investment advice or predictions. I can analyse " +
          'what you hold, your returns, and your allocation instead.',
      );
    }

    if (!this.toolsOffered) {
      return new AIMessage('[stub] Final answer from gathered facts.');
    }

    const { name, args } = route(question);
    return new AIMessage({
      content: '',
      tool_calls: [{ id: `stub_${randomUUID().slice(0, 8)}`, name, args }],
    });
  }
}

function route(q: string): { name: string; args: Record<string, unknown> } {
  if (
    /expense ratio|benchmark|mandate|factsheet|document|what does|invest in|objective|lock[- ]?in|who (manages|runs)|manager|index.*(track|benchmark)/.test(
      q,
    )
  ) {
    return { name: 'search_documents', args: { query: q } };
  }
  if (/xirr|return|how (have|did) i|performance/.test(q)) {
    return { name: 'calculate_xirr', args: { scope: 'portfolio' } };
  }
  if (
    /allocat|exposure|concentrat|diversif|small[- ]?cap|large[- ]?cap|multi[- ]?cap|equity|debt|split|percentage|% of/.test(
      q,
    )
  ) {
    // market_cap for cap-tier questions, category for equity/debt questions.
    const gb = /small[- ]?cap|large[- ]?cap|mid[- ]?cap|multi[- ]?cap/.test(q)
      ? 'market_cap'
      : 'category';
    return { name: 'get_asset_allocation', args: { group_by: gb } };
  }
  if (/transaction|sip|invested|ledger/.test(q)) {
    return { name: 'get_transactions', args: {} };
  }
  return { name: 'get_holdings', args: {} };
}

function lastHumanText(messages: BaseMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].getType() === 'human') return textOf(messages[i]);
  }
  return '';
}

function textOf(message: BaseMessage): string {
  const c = message.content;
  if (typeof c === 'string') return c;
  return c
    .map((b) => (typeof b === 'object' && b && 'text' in b ? String(b.text) : ''))
    .join('');
}
