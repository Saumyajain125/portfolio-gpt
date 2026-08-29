import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { Repository } from 'typeorm';
import { Scheme } from '../database/entities';
import { cleanSchemeName } from './text';
import type { ParsedFolio, ParsedScheme, ParsedStatement } from './types';

/** Lowercased, punctuation-stripped form for fuzzy comparison. */
function canon(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(growth|regular|direct|plan|option|payout|idcw|reinvest(ment)?|dividend)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Dice coefficient over word-bigrams — cheap fuzzy match for scheme names. */
function similarity(a: string, b: string): number {
  const bigrams = (s: string) => {
    const words = s.split(' ').filter(Boolean);
    const grams = new Set<string>();
    for (let i = 0; i < words.length - 1; i++) grams.add(words[i] + words[i + 1]);
    if (words.length === 1) grams.add(words[0]);
    return grams;
  };
  const ga = bigrams(a);
  const gb = bigrams(b);
  if (!ga.size || !gb.size) return 0;
  let overlap = 0;
  for (const g of ga) if (gb.has(g)) overlap++;
  return (2 * overlap) / (ga.size + gb.size);
}

/**
 * Name-only matching must clear this before it is trusted. The old 0.5 was low
 * enough to confuse funds that differ only in the word that matters: "Nippon
 * India Large Cap Fund" against seeded "Nippon India Small Cap Fund" scores
 * exactly 0.5, so a real large-cap holding was written under the small-cap code
 * and displayed under the wrong name and category.
 *
 * A wrong match is far worse than no match, and no match is no longer
 * destructive now that unknown schemes are registered from the statement — so
 * this is deliberately strict.
 */
const NAME_MATCH_THRESHOLD = 0.8;

/**
 * Resolve raw statement scheme names to canonical scheme_codes (PRD §11.1
 * step 4). ISIN is authoritative; otherwise alias exact-match, then a strict
 * fuzzy name match within the same AMC.
 *
 * Anything still unresolved is registered as a new scheme from the statement
 * itself. `holdings.scheme_code` carries an FK to `schemes`, so a scheme that
 * doesn't resolve cannot be written — and the seeded catalogue is ten demo
 * funds. Every real fund outside those ten was therefore skipped by the writer,
 * which is why uploading a genuine CAS produced an empty sidebar. A CAS states
 * the ISIN and the scheme name, which is all a `schemes` row needs; `category`
 * is what we genuinely don't know, so it is recorded as 'unknown' rather than
 * guessed.
 */
@Injectable()
export class SchemeNormaliser {
  constructor(
    @InjectRepository(Scheme) private readonly schemes: Repository<Scheme>,
  ) {}

  async normalise(statement: ParsedStatement): Promise<void> {
    const all = await this.schemes.find();
    const byIsin = new Map(
      all.filter((s) => s.isin).map((s) => [s.isin as string, s]),
    );

    for (const folio of statement.folios) {
      for (const scheme of folio.schemes) {
        scheme.schemeCode =
          this.match(scheme, folio, all, byIsin) ??
          (await this.register(scheme, folio, all, byIsin));
      }
    }
  }

  private match(
    scheme: ParsedScheme,
    folio: ParsedFolio,
    all: Scheme[],
    byIsin: Map<string, Scheme>,
  ): string | null {
    if (scheme.isin && byIsin.has(scheme.isin)) {
      return byIsin.get(scheme.isin)!.schemeCode;
    }

    const target = canon(cleanSchemeName(scheme.rawName));
    if (!target) return null;

    for (const s of all) {
      if (s.aliases.some((a) => canon(a) === target)) return s.schemeCode;
    }

    // Name-only matching is confined to the folio's AMC. Two AMCs use much the
    // same words for the same category of fund, so an unconstrained best-match
    // across the whole catalogue is how funds end up filed under a competitor's
    // scheme code.
    const amc = canon(folio.amc);
    let best: { code: string; score: number } | null = null;
    for (const s of all) {
      if (amc && canon(s.amc) !== amc) continue;
      const score = Math.max(
        similarity(target, canon(s.name)),
        ...s.aliases.map((a) => similarity(target, canon(a))),
      );
      if (!best || score > best.score) best = { code: s.schemeCode, score };
    }
    return best && best.score >= NAME_MATCH_THRESHOLD ? best.code : null;
  }

  /**
   * Insert a scheme discovered in the statement and return its code. Keyed on
   * the ISIN where the CAS prints one — stable, unique, and what a later
   * catalogue entry for the same fund would match on — and otherwise on a hash
   * of the canonical name so re-uploads stay idempotent rather than accumulating
   * a fresh row per parse.
   */
  private async register(
    scheme: ParsedScheme,
    folio: ParsedFolio,
    all: Scheme[],
    byIsin: Map<string, Scheme>,
  ): Promise<string | null> {
    const name = cleanSchemeName(scheme.rawName);
    if (!scheme.isin && !canon(name)) return null;

    const schemeCode =
      scheme.isin ??
      `CAS-${createHash('sha1').update(canon(name)).digest('hex').slice(0, 12)}`;

    const row: Scheme = {
      schemeCode,
      name: name || schemeCode,
      amc: folio.amc && folio.amc !== 'Unknown' ? folio.amc : 'Unknown',
      category: 'unknown',
      subCategory: null,
      marketCap: null,
      isin: scheme.isin,
      aliases: name ? [name] : [],
    };

    // Concurrent parses can discover the same fund at the same time; the insert
    // is a no-op if it is already there.
    await this.schemes
      .createQueryBuilder()
      .insert()
      .values(row)
      .orIgnore()
      .execute();

    // Keep the in-memory catalogue current so a second folio holding the same
    // fund resolves by ISIN instead of registering it again.
    all.push(row);
    if (row.isin) byIsin.set(row.isin, row);

    return schemeCode;
  }
}
