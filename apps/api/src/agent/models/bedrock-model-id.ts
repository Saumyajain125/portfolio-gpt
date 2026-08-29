/**
 * Resolve `LLM_MODEL` to an Anthropic **inference profile** id.
 *
 * Claude on Bedrock is generally reachable only through a cross-region
 * inference profile, not a bare `anthropic.claude-…` id. This is easy to miss
 * because the failure is indistinguishable from having no access at all:
 * `get-foundation-model-availability` reports the *base* model as
 * NOT_AVAILABLE, and the Mantle endpoint answers a bare id with
 * `404 not_found_error`, so an account that can happily invoke
 * `global.anthropic.claude-sonnet-4-6` looks completely locked out.
 * `aws bedrock list-inference-profiles` is what actually answers the question.
 *
 * Current models live under `global.`, older ones under a regional geography
 * (`apac.`, `eu.`, `us.`). Since that split cannot be derived from the name, an
 * id that already carries a geography is passed through untouched — set
 * `LLM_MODEL` to a full profile id when using anything but a current model.
 */
export function toBedrockModelId(model: string): string {
  if (GEOGRAPHIES.some((g) => model.startsWith(g))) return model;
  const bare = model.startsWith('anthropic.') ? model : `anthropic.${model}`;
  return `global.${bare}`;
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

const GEOGRAPHIES = ['global.', 'apac.', 'eu.', 'us.', 'us-gov.'];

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
