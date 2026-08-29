import { ChatAnthropic } from '@langchain/anthropic';
import { ChatBedrockConverse } from '@langchain/aws';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { toBedrockModelId, toNovaModelId } from './bedrock-model-id';
import { StubChatModel } from './stub-chat-model';

export type LlmProviderName = 'anthropic' | 'bedrock' | 'nova' | 'stub';

/**
 * The provider this environment will actually use, including the keyless
 * fail-soft to the stub. Shared by the graph and the eval harness: the harness
 * gates a run against the previous baseline *for the same provider*, so a second
 * copy of this rule would silently compare Bedrock runs to stub ones.
 */
export function resolveLlmProviderName(): LlmProviderName {
  const choice = process.env.LLM_PROVIDER ?? 'anthropic';
  if (choice === 'stub') return 'stub';
  // AWS credentials resolve asynchronously through the provider chain, so there
  // is nothing to fail soft on — an explicit choice is honoured.
  if (choice === 'bedrock') return 'bedrock';
  if (choice === 'nova') return 'nova';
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

  if (provider === 'nova') {
    const region = process.env.BEDROCK_REGION ?? process.env.AWS_REGION ?? 'ap-south-1';
    // Nova speaks Converse, not the Messages API, so it cannot share the
    // ChatAnthropic path the way Bedrock-hosted Claude does. The graph is
    // unaffected: it depends on BaseChatModel + bindTools, not on a wire format.
    return new ChatBedrockConverse({
      model: toNovaModelId(process.env.LLM_MODEL ?? 'nova-pro-v1:0', region),
      region,
      maxTokens,
      // Credentials come from the standard AWS chain via BedrockRuntimeClient,
      // which also honours AWS_BEARER_TOKEN_BEDROCK — so a Bedrock API key works
      // here as well as on the Mantle path.
    });
  }

  if (provider === 'bedrock') {
    // Converse with an inference profile, not the Mantle endpoint (reversing
    // AD-25). Mantle takes bare `anthropic.claude-…` ids, and on an account
    // whose access is granted via inference profiles every one of those 404s
    // with "the model does not exist" — indistinguishable from having no access
    // at all. Converse addresses the profile directly and works.
    return new ChatBedrockConverse({
      model: toBedrockModelId(model),
      region: process.env.BEDROCK_REGION ?? process.env.AWS_REGION ?? 'us-east-1',
      maxTokens,
    });
  }

  return new ChatAnthropic({
    model,
    maxTokens,
    apiKey: process.env.ANTHROPIC_API_KEY,
  });
}
