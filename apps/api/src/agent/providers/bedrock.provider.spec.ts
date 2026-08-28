import { toBedrockModelId } from './bedrock.provider';

describe('toBedrockModelId', () => {
  it('adds the Bedrock provider prefix to a bare model id', () => {
    expect(toBedrockModelId('claude-sonnet-5')).toBe('anthropic.claude-sonnet-5');
    expect(toBedrockModelId('claude-opus-5')).toBe('anthropic.claude-opus-5');
  });

  it('leaves an already-prefixed id alone', () => {
    expect(toBedrockModelId('anthropic.claude-sonnet-5')).toBe(
      'anthropic.claude-sonnet-5',
    );
  });
});

describe('BedrockProvider', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    jest.resetModules();
  });

  /**
   * Every provider class is instantiated by Nest regardless of which one is
   * selected, and the Mantle client throws without a resolvable region — so
   * construction must not touch the client. Regressing this breaks boot for
   * every stub/dev run, not just Bedrock ones.
   */
  it('constructs without AWS config', async () => {
    delete process.env.BEDROCK_REGION;
    delete process.env.AWS_REGION;
    delete process.env.AWS_DEFAULT_REGION;

    const { BedrockProvider } = await import('./bedrock.provider');
    expect(() => new BedrockProvider()).not.toThrow();
  });
});
