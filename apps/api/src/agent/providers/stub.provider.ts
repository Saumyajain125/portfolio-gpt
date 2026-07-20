import { Injectable } from '@nestjs/common';
import type {
  AgentProvider,
  ProviderEvent,
  StreamOptions,
} from './provider.interface';

/**
 * Dev/test provider: streams a canned response so the walking skeleton and the
 * loop tests run without an API key or network. Selected via LLM_PROVIDER=stub.
 */
@Injectable()
export class StubProvider implements AgentProvider {
  readonly name = 'stub';

  async *stream(opts: StreamOptions): AsyncIterable<ProviderEvent> {
    const lastUser = opts.messages.at(-1);
    const echo =
      typeof lastUser?.content === 'string'
        ? lastUser.content
        : JSON.stringify(lastUser?.content ?? '');
    const words =
      `[stub] PortfolioGPT walking skeleton. You said: "${echo}". ` +
      `Set LLM_PROVIDER=anthropic and ANTHROPIC_API_KEY for real responses.`;
    for (const word of words.split(/(?<= )/)) {
      await new Promise((r) => setTimeout(r, 15));
      yield { type: 'text_delta', text: word };
    }
    yield {
      type: 'message_end',
      stopReason: 'end_turn',
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
}
