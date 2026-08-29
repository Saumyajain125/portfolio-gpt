import type { DataSource } from 'typeorm';
import type { EmbeddingProvider } from '../embedding/providers/embedding.provider';
import { RetrievalService } from './retrieval.service';

/**
 * `scheme_code` reaches this service straight from the model, which reaches for
 * whatever names the fund in its context — the printed name, a slug, the ISIN —
 * not necessarily the AMFI code the column stores. Used as an equality filter,
 * an unrecognised value matched nothing and returned an empty result set with no
 * error: the model then answered with no source and cited nothing, which is what
 * took every retrieval eval case to zero.
 */
describe('RetrievalService scheme scoping', () => {
  /** Records the scope predicate the search query was built with. */
  function harness(known: Record<string, string>) {
    const seen: { scopeSql: string; params: unknown[] } = {
      scopeSql: '',
      params: [],
    };

    const db = {
      query: jest.fn(async (sql: string, params: unknown[]) => {
        if (sql.includes('FROM schemes')) {
          const code = known[String(params[0])];
          return code ? [{ scheme_code: code }] : [];
        }
        seen.scopeSql = sql.includes('c.scheme_code = $4')
          ? 'explicit'
          : 'holdings';
        seen.params = params;
        return [];
      }),
    } as unknown as DataSource;

    const embedder: EmbeddingProvider = {
      embed: async (texts: string[]) => texts.map(() => [0.1, 0.2, 0.3]),
    } as EmbeddingProvider;

    return { service: new RetrievalService(db, embedder), seen };
  }

  const KNOWN = { '120503': '120503', INF846K01131: '120503' };

  it('scopes to the named scheme when the code resolves', async () => {
    const { service, seen } = harness(KNOWN);
    await service.search('expense ratio', { userId: 'u1', schemeCode: '120503' });

    expect(seen.scopeSql).toBe('explicit');
    expect(seen.params[3]).toBe('120503');
  });

  it('resolves an ISIN to its scheme code', async () => {
    const { service, seen } = harness(KNOWN);
    await service.search('expense ratio', {
      userId: 'u1',
      schemeCode: 'INF846K01131',
    });

    expect(seen.scopeSql).toBe('explicit');
    expect(seen.params[3]).toBe('120503');
  });

  it('falls back to the holdings scope when the code is a fund name', async () => {
    const { service, seen } = harness(KNOWN);
    await service.search('expense ratio', {
      userId: 'u1',
      schemeCode: 'Axis ELSS Tax Saver Fund',
    });

    expect(seen.scopeSql).toBe('holdings');
    expect(seen.params[3]).toBe('u1'); // scoped to the user, not emptied
  });

  it('falls back rather than returning nothing for an invented code', async () => {
    const { service, seen } = harness(KNOWN);
    await service.search('expense ratio', {
      userId: 'u1',
      schemeCode: 'AXIS_ELSS',
    });

    expect(seen.scopeSql).toBe('holdings');
  });

  it('uses the holdings scope when no scheme is named at all', async () => {
    const { service, seen } = harness(KNOWN);
    await service.search('expense ratio', { userId: 'u1' });

    expect(seen.scopeSql).toBe('holdings');
    expect(seen.params[3]).toBe('u1');
  });
});
