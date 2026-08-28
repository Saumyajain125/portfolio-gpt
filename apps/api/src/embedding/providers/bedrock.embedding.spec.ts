/**
 * The dimension guard runs before any InvokeModel call, so these assert the
 * failure mode without touching AWS. `EMBEDDING_DIMENSIONS` is read at module
 * load, hence the isolated re-import per case.
 */
async function providerWith(env: Record<string, string>) {
  jest.resetModules();
  Object.assign(process.env, env);
  const { BedrockEmbeddingProvider } = await import('./bedrock.embedding');
  return new BedrockEmbeddingProvider();
}

describe('BedrockEmbeddingProvider dimension guard', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    jest.resetModules();
  });

  it('rejects Titan v2 at a width it cannot emit', async () => {
    const p = await providerWith({
      EMBEDDING_MODEL: 'amazon.titan-embed-text-v2:0',
      EMBEDDING_DIMENSIONS: '1536',
    });
    await expect(p.embed(['hello'])).rejects.toThrow(/supports 256\/512\/1024/);
  });

  it('rejects Titan v1 at anything other than its fixed 1536', async () => {
    const p = await providerWith({
      EMBEDDING_MODEL: 'amazon.titan-embed-text-v1',
      EMBEDDING_DIMENSIONS: '1024',
    });
    await expect(p.embed(['hello'])).rejects.toThrow(/fixed 1536-d output/);
  });

  it('short-circuits an empty batch without configuration checks', async () => {
    const p = await providerWith({
      EMBEDDING_MODEL: 'amazon.titan-embed-text-v2:0',
      EMBEDDING_DIMENSIONS: '1536',
    });
    await expect(p.embed([])).resolves.toEqual([]);
  });
});
