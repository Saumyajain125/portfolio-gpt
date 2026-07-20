import { Module } from '@nestjs/common';
import { AnthropicProvider } from './providers/anthropic.provider';
import { StubProvider } from './providers/stub.provider';
import { AGENT_PROVIDER } from './providers/provider.interface';

@Module({
  providers: [
    AnthropicProvider,
    StubProvider,
    {
      provide: AGENT_PROVIDER,
      inject: [AnthropicProvider, StubProvider],
      useFactory: (anthropic: AnthropicProvider, stub: StubProvider) => {
        const choice = process.env.LLM_PROVIDER ?? 'anthropic';
        if (choice === 'stub') return stub;
        if (!process.env.ANTHROPIC_API_KEY) {
          // Fail soft in dev: skeleton must stream without a key.
          console.warn(
            'ANTHROPIC_API_KEY not set — falling back to stub provider',
          );
          return stub;
        }
        return anthropic;
      },
    },
  ],
  exports: [AGENT_PROVIDER],
})
export class AgentModule {}
