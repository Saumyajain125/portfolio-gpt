import { Module } from '@nestjs/common';
import { ToolsModule } from '../tools/tools.module';
import { AgentService } from './agent.service';
import { AnthropicProvider } from './providers/anthropic.provider';
import { AGENT_PROVIDER } from './providers/provider.interface';
import { StubProvider } from './providers/stub.provider';

@Module({
  imports: [ToolsModule],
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
          // Fail soft in dev: the loop runs on the stub without a key.
          console.warn(
            'ANTHROPIC_API_KEY not set — falling back to stub provider',
          );
          return stub;
        }
        return anthropic;
      },
    },
    AgentService,
  ],
  exports: [AGENT_PROVIDER, AgentService],
})
export class AgentModule {}
