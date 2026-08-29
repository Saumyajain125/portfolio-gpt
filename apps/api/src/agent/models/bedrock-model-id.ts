/**
 * Bedrock model ids carry an `anthropic.` provider prefix. Accept either
 * spelling in `LLM_MODEL` so flipping `LLM_PROVIDER=bedrock` doesn't also
 * require editing the model id (a 404 that reads like a missing-model error).
 */
export function toBedrockModelId(model: string): string {
  return model.startsWith('anthropic.') ? model : `anthropic.${model}`;
}

/**
 * Geography prefix for a cross-region inference profile.
 *
 * Nova refuses a bare model id with "Invocation of model ID … with on-demand
 * throughput isn't supported" — it is only reachable through an inference
 * profile, whose id is the model id prefixed by the region's geography.
 */
export function inferenceProfilePrefix(region: string): string {
  if (region.startsWith('ap-')) return 'apac.';
  if (region.startsWith('eu-')) return 'eu.';
  if (region.startsWith('us-gov-')) return 'us-gov.';
  if (region.startsWith('us-')) return 'us.';
  // ca-, sa-, me-, af- have no published geography profile; send the id as
  // given and let Bedrock report what it supports rather than guessing.
  return '';
}

const GEOGRAPHIES = ['apac.', 'eu.', 'us.', 'us-gov.'];

/**
 * Resolve `LLM_MODEL` to a Nova inference-profile id for `region`. Accepts a
 * bare id (`amazon.nova-pro-v1:0`), a short id (`nova-pro-v1:0`), or an id that
 * already carries a geography prefix, so the variable can be written whichever
 * way is to hand without silently producing an unroutable id.
 */
export function toNovaModelId(model: string, region: string): string {
  if (GEOGRAPHIES.some((g) => model.startsWith(g))) return model;
  const bare = model.startsWith('amazon.') ? model : `amazon.${model}`;
  return `${inferenceProfilePrefix(region)}${bare}`;
}
