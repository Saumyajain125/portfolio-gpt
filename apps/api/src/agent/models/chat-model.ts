import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import { ChatAnthropic } from '@langchain/anthropic';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { toBedrockModelId } from './bedrock-model-id';
import { StubChatModel } from './stub-chat-model';

export type LlmProviderName = 'anthropic' | 'bedrock' | 'stub';

/**
 * The provider this environment will actually use, including the keyless
 * fail-soft to the stub. Shared by the graph and the eval harness: the harness
 * gates a run against the previous baseline *for the same provider*, so a second
 * copy of this rule would silently compare Bedrock runs to stub ones.
 */
export function resolveLlmProviderName(): LlmProviderName {
  const choice = process.env.LLM_PROVIDER ?? 'anthropic';
  if (choice === 'stub') return 'stub';
  // Bedrock credentials resolve asynchronously through the AWS provider chain,
  // so there is nothing to fail soft on — an explicit choice is honoured.
  if (choice === 'bedrock') return 'bedrock';
  return process.env.ANTHROPIC_API_KEY ? 'anthropic' : 'stub';
}

/**
 * The chat model backing the agent graph.
 *
 * Bedrock goes through `ChatAnthropic`'s `createClient` hook rather than
 * `ChatBedrockConverse`: the Mantle endpoint serves the same Messages API as the
 * direct provider, so both paths keep identical request/response shapes and tool
 * semantics. Routing Bedrock through Converse instead would fork the behaviour
 * the eval harness measures across providers, which is the thing the provider
 * abstraction exists to prevent (AD-14).
 */
export function createChatModel(): BaseChatModel {
  const provider = resolveLlmProviderName();
  const model = process.env.LLM_MODEL ?? 'claude-sonnet-5';
  const maxTokens = Number(process.env.LLM_MAX_TOKENS ?? 1024);

  if (provider === 'stub') return new StubChatModel();

  if (provider === 'bedrock') {
    return new ChatAnthropic({
      model: toBedrockModelId(model),
      maxTokens,
      // Key is unused on this path — SigV4 comes from the AWS credential chain —
      // but ChatAnthropic requires one to be present before it builds a client.
      apiKey: 'bedrock-sigv4',
      createClient: () =>
        new AnthropicBedrockMantle({
          // undefined → the SDK falls back to AWS_REGION / AWS_DEFAULT_REGION.
          awsRegion: process.env.BEDROCK_REGION,
        }) as never,
    });
  }

  return new ChatAnthropic({
    model,
    maxTokens,
    apiKey: process.env.ANTHROPIC_API_KEY,
  });
}
