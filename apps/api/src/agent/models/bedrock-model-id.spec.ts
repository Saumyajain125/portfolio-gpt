import {
  inferenceProfilePrefix,
  toBedrockModelId,
  toNovaModelId,
} from './bedrock-model-id';

describe('toBedrockModelId', () => {
  it('adds the Bedrock provider prefix to a bare model id', () => {
    expect(toBedrockModelId('claude-sonnet-5')).toBe('anthropic.claude-sonnet-5');
  });

  it('leaves an already-prefixed id alone', () => {
    expect(toBedrockModelId('anthropic.claude-sonnet-5')).toBe(
      'anthropic.claude-sonnet-5',
    );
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
