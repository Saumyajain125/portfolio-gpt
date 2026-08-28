import { AnthropicBedrockMantle } from '@anthropic-ai/bedrock-sdk';
import { Injectable } from '@nestjs/common';
import {
  AnthropicShapeProvider,
  type MessagesResource,
} from './anthropic-shape.provider';

/**
 * Bedrock model ids carry an `anthropic.` provider prefix. Accept either
 * spelling in `LLM_MODEL` so flipping `LLM_PROVIDER=bedrock` doesn't also
 * require editing the model id (a 404 that reads like a missing-model error).
 */
export function toBedrockModelId(model: string): string {
  return model.startsWith('anthropic.') ? model : `anthropic.${model}`;
}

/**
 * Claude via Amazon Bedrock, on the Mantle endpoint
 * (`https://bedrock-mantle.{region}.api.aws/anthropic`) — the Messages-API
 * surface, not the legacy `bedrock-runtime` InvokeModel/Converse path. Same
 * request/response shape as the direct API, so the agent loop, tool schemas and
 * SSE contract are unchanged.
 *
 * Auth is SigV4 over the standard AWS credential chain (env vars → shared
 * profile → ECS/EKS task role → EC2 instance role), so nothing project-specific
 * holds a long-lived secret in deploy. `AWS_BEARER_TOKEN_BEDROCK` is honoured by
 * the SDK as a bearer-token alternative for local use.
 */
@Injectable()
export class BedrockProvider extends AnthropicShapeProvider {
  readonly name = 'bedrock';
  protected readonly model = toBedrockModelId(
    process.env.LLM_MODEL ?? 'claude-sonnet-5',
  );

  private client?: MessagesResource;
  protected get messages(): MessagesResource {
    // Constructed lazily: the Mantle client throws when no region is resolvable,
    // and this class is instantiated even when another provider is selected.
    return (this.client ??= new AnthropicBedrockMantle({
      // undefined → the SDK falls back to AWS_REGION / AWS_DEFAULT_REGION.
      awsRegion: process.env.BEDROCK_REGION,
    }).messages);
  }
}
