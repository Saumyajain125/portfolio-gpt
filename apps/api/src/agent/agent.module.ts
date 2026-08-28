import { Module } from '@nestjs/common';
import { ToolsModule } from '../tools/tools.module';
import { AgentService } from './agent.service';
import { AnthropicProvider } from './providers/anthropic.provider';
import { BedrockProvider } from './providers/bedrock.provider';
import {
  AGENT_PROVIDER,
  resolveLlmProviderName,
} from './providers/provider.interface';
import { StubProvider } from './providers/stub.provider';

@Module({
  imports: [ToolsModule],
  providers: [
    AnthropicProvider,
    BedrockProvider,
    StubProvider,
    {
      provide: AGENT_PROVIDER,
      inject: [AnthropicProvider, BedrockProvider, StubProvider],
      useFactory: (
        anthropic: AnthropicProvider,
        bedrock: BedrockProvider,
        stub: StubProvider,
      ) => {
        const name = resolveLlmProviderName();
        if (name === 'stub') {
          if (process.env.LLM_PROVIDER !== 'stub') {
            // Fail soft in dev: the loop runs on the stub without a key.
            console.warn(
              'ANTHROPIC_API_KEY not set — falling back to stub provider',
            );
          }
          return stub;
        }
        return name === 'bedrock' ? bedrock : anthropic;
      },
    },
    AgentService,
  ],
  exports: [AGENT_PROVIDER, AgentService],
})
export class AgentModule {}
