/**
 * Bedrock model ids carry an `anthropic.` provider prefix. Accept either
 * spelling in `LLM_MODEL` so flipping `LLM_PROVIDER=bedrock` doesn't also
 * require editing the model id (a 404 that reads like a missing-model error).
 */
export function toBedrockModelId(model: string): string {
  return model.startsWith('anthropic.') ? model : `anthropic.${model}`;
}
