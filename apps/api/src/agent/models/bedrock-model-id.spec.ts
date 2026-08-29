import {
  inferenceProfilePrefix,
  toBedrockModelId,
  toNovaModelId,
} from './bedrock-model-id';

/**
 * Claude on Bedrock is reached through a cross-region inference profile, not a
 * bare `anthropic.claude-…` id. A bare id 404s with "the model does not exist",
 * which reads as no-access rather than a naming mistake — so this resolver is
 * what stands between a working config and a misleading dead end.
 */
describe('toBedrockModelId', () => {
  it('resolves a bare model name to a global inference profile', () => {
    expect(toBedrockModelId('claude-sonnet-4-6')).toBe(
      'global.anthropic.claude-sonnet-4-6',
    );
  });

  it('resolves a provider-qualified id to a profile', () => {
    expect(toBedrockModelId('anthropic.claude-sonnet-4-6')).toBe(
      'global.anthropic.claude-sonnet-4-6',
    );
  });

  /**
   * Current models live under `global.`, older ones under a regional geography,
   * and that split cannot be derived from the name — so an explicit profile id
   * must survive untouched.
   */
  it('passes through an id that already names a profile', () => {
    for (const id of [
      'global.anthropic.claude-sonnet-4-6',
      'apac.anthropic.claude-3-7-sonnet-20250219-v1:0',
      'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
    ]) {
      expect(toBedrockModelId(id)).toBe(id);
    }
  });
});

describe('inferenceProfilePrefix', () => {
  it.each([
    ['ap-south-1', 'apac.'],
    ['ap-northeast-1', 'apac.'],
    ['eu-west-1', 'eu.'],
    ['us-east-1', 'us.'],
    ['us-gov-west-1', 'us-gov.'],
  ])('maps %s to %s', (region, prefix) => {
    expect(inferenceProfilePrefix(region)).toBe(prefix);
  });

  /** Guessing a prefix for a geography that has none produces an unroutable id. */
  it('returns no prefix for regions without a published geography', () => {
    expect(inferenceProfilePrefix('sa-east-1')).toBe('');
    expect(inferenceProfilePrefix('ca-central-1')).toBe('');
  });
});

/**
 * Nova rejects a bare model id outright — "Invocation of model ID
 * amazon.nova-pro-v1:0 with on-demand throughput isn't supported" — so the id
 * has to name a cross-region inference profile. Getting this wrong looks like a
 * capability problem rather than a naming one.
 */
describe('toNovaModelId', () => {
  it('builds an inference-profile id from a short name', () => {
    expect(toNovaModelId('nova-pro-v1:0', 'ap-south-1')).toBe(
      'apac.amazon.nova-pro-v1:0',
    );
  });

  it('builds one from a fully qualified bare id', () => {
    expect(toNovaModelId('amazon.nova-lite-v1:0', 'ap-south-1')).toBe(
      'apac.amazon.nova-lite-v1:0',
    );
  });

  it('follows the region rather than assuming APAC', () => {
    expect(toNovaModelId('nova-micro-v1:0', 'us-east-1')).toBe(
      'us.amazon.nova-micro-v1:0',
    );
    expect(toNovaModelId('nova-micro-v1:0', 'eu-west-1')).toBe(
      'eu.amazon.nova-micro-v1:0',
    );
  });

  it('does not double-prefix an id that already names a profile', () => {
    expect(toNovaModelId('apac.amazon.nova-pro-v1:0', 'ap-south-1')).toBe(
      'apac.amazon.nova-pro-v1:0',
    );
    expect(toNovaModelId('us.amazon.nova-pro-v1:0', 'ap-south-1')).toBe(
      'us.amazon.nova-pro-v1:0',
    );
  });
});
