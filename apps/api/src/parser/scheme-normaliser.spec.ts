import type { Repository } from 'typeorm';
import type { Scheme } from '../database/entities';
import { SchemeNormaliser } from './scheme-normaliser';
import type { ParsedScheme, ParsedStatement } from './types';

const seeded = (over: Partial<Scheme>): Scheme =>
  ({
    schemeCode: '000000',
    name: 'Some Fund',
    amc: 'Some Mutual Fund',
    category: 'equity',
    subCategory: null,
    marketCap: null,
    isin: null,
    aliases: [],
    ...over,
  }) as Scheme;

const CATALOGUE: Scheme[] = [
  seeded({
    schemeCode: '118955',
    name: 'HDFC Flexi Cap Fund - Growth',
    amc: 'HDFC Mutual Fund',
    isin: 'INF179K01608',
    aliases: ['HDFC Flexi Cap Fund', 'HDFC Equity Fund'],
  }),
  seeded({
    schemeCode: '118778',
    name: 'Nippon India Small Cap Fund - Growth',
    amc: 'Nippon India Mutual Fund',
    isin: 'INF204KB14I2',
    aliases: ['Nippon India Small Cap Fund'],
  }),
];

/** In-memory `schemes` repository: records what the normaliser inserts. */
function repo(rows: Scheme[]) {
  const inserted: Scheme[] = [];
  const fake = {
    // A fresh array per call: the normaliser appends what it registers to the
    // list it was given, so handing out the shared fixture would let one test's
    // registrations satisfy the next one's lookup.
    find: async () => [...rows],
    createQueryBuilder: () => ({
      insert: () => ({
        values: (v: Scheme) => ({
          orIgnore: () => ({
            execute: async () => {
              inserted.push(v);
            },
          }),
        }),
      }),
    }),
  };
  return { repo: fake as unknown as Repository<Scheme>, inserted };
}

const scheme = (rawName: string, isin: string | null = null): ParsedScheme => ({
  rawName,
  isin,
  schemeCode: null,
  openingUnits: 0,
  closingUnits: 100,
  closingNav: 10,
  closingNavDate: '2024-03-31',
  transactions: [],
});

const statement = (amc: string, ...schemes: ParsedScheme[]): ParsedStatement => ({
  registrar: 'CAMS',
  statementFrom: '2023-04-01',
  statementTo: '2024-03-31',
  asOf: '2024-03-31',
  folios: [{ folioNo: '12345678', amc, schemes }],
});

describe('SchemeNormaliser matching', () => {
  it('resolves by ISIN, which is authoritative', async () => {
    const { repo: r, inserted } = repo(CATALOGUE);
    const s = statement('HDFC Mutual Fund', scheme('HDFC Flexi Cap Fund - Growth', 'INF179K01608'));
    await new SchemeNormaliser(r).normalise(s);

    expect(s.folios[0].schemes[0].schemeCode).toBe('118955');
    expect(inserted).toHaveLength(0);
  });

  it('resolves an exact alias', async () => {
    const { repo: r } = repo(CATALOGUE);
    const s = statement('HDFC Mutual Fund', scheme('HDFC Equity Fund'));
    await new SchemeNormaliser(r).normalise(s);

    expect(s.folios[0].schemes[0].schemeCode).toBe('118955');
  });

  /**
   * The mismap the old 0.5 threshold allowed: word-bigram similarity between
   * "Nippon India Large Cap Fund" and "Nippon India Small Cap Fund" is exactly
   * 0.5, so a real large-cap holding was written under the small-cap scheme code
   * and shown under the wrong name and category.
   */
  it('does not file a large-cap fund under a same-AMC small-cap code', async () => {
    const { repo: r, inserted } = repo(CATALOGUE);
    const s = statement(
      'Nippon India Mutual Fund',
      scheme('Nippon India Large Cap Fund - Growth', 'INF204KB19G6'),
    );
    await new SchemeNormaliser(r).normalise(s);

    expect(s.folios[0].schemes[0].schemeCode).not.toBe('118778');
    expect(inserted[0]).toMatchObject({ name: 'Nippon India Large Cap Fund - Growth' });
  });

  it('never matches a fund to a different AMC on name alone', async () => {
    const { repo: r } = repo(CATALOGUE);
    const s = statement('Axis Mutual Fund', scheme('Axis Flexi Cap Fund - Growth'));
    await new SchemeNormaliser(r).normalise(s);

    expect(s.folios[0].schemes[0].schemeCode).not.toBe('118955');
  });
});

/**
 * `holdings.scheme_code` is an FK to `schemes`, and the writer skips any scheme
 * that doesn't resolve. With a ten-fund seeded catalogue that meant every real
 * fund was silently dropped — the reason a genuine CAS produced an empty
 * sidebar.
 */
describe('SchemeNormaliser registration of unknown funds', () => {
  it('registers a fund that is not in the catalogue instead of dropping it', async () => {
    const { repo: r, inserted } = repo(CATALOGUE);
    const s = statement(
      'Quant Mutual Fund',
      scheme('Quant Small Cap Fund - Direct Growth', 'INF966L01AG9'),
    );
    await new SchemeNormaliser(r).normalise(s);

    expect(s.folios[0].schemes[0].schemeCode).toBe('INF966L01AG9');
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      schemeCode: 'INF966L01AG9',
      amc: 'Quant Mutual Fund',
      isin: 'INF966L01AG9',
    });
  });

  it('records the category as unknown rather than guessing one', async () => {
    const { repo: r, inserted } = repo(CATALOGUE);
    await new SchemeNormaliser(r).normalise(
      statement('Quant Mutual Fund', scheme('Quant Small Cap Fund', 'INF966L01AG9')),
    );

    expect(inserted[0].category).toBe('unknown');
    expect(inserted[0].subCategory).toBeNull();
  });

  it('strips advisor and registrar noise from the registered name', async () => {
    const { repo: r, inserted } = repo(CATALOGUE);
    await new SchemeNormaliser(r).normalise(
      statement(
        'Quant Mutual Fund',
        scheme('Quant Small Cap Fund - Growth (Advisor: ARN-12345) Registrar : CAMS', 'INF966L01AG9'),
      ),
    );

    expect(inserted[0].name).toBe('Quant Small Cap Fund - Growth');
  });

  it('registers a fund with no ISIN under a stable name-derived code', async () => {
    const s1 = statement('Quant Mutual Fund', scheme('Quant Small Cap Fund'));
    const s2 = statement('Quant Mutual Fund', scheme('Quant Small Cap Fund'));
    const a = repo(CATALOGUE);
    const b = repo(CATALOGUE);

    await new SchemeNormaliser(a.repo).normalise(s1);
    await new SchemeNormaliser(b.repo).normalise(s2);

    const code = s1.folios[0].schemes[0].schemeCode;
    expect(code).toMatch(/^CAS-[0-9a-f]{12}$/);
    expect(s2.folios[0].schemes[0].schemeCode).toBe(code); // idempotent re-upload
  });

  it('registers the same fund once when it appears in two folios', async () => {
    const { repo: r, inserted } = repo(CATALOGUE);
    const s: ParsedStatement = {
      registrar: 'CAMS',
      statementFrom: null,
      statementTo: '2024-03-31',
      asOf: '2024-03-31',
      folios: [
        { folioNo: '111', amc: 'Quant Mutual Fund', schemes: [scheme('Quant Small Cap Fund', 'INF966L01AG9')] },
        { folioNo: '222', amc: 'Quant Mutual Fund', schemes: [scheme('Quant Small Cap Fund', 'INF966L01AG9')] },
      ],
    };
    await new SchemeNormaliser(r).normalise(s);

    expect(inserted).toHaveLength(1);
    expect(s.folios[1].schemes[0].schemeCode).toBe('INF966L01AG9');
  });
});
