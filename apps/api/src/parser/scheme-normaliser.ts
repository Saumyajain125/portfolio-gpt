import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Scheme } from '../database/entities';
import type { ParsedStatement } from './types';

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
 * Resolve raw statement scheme names to canonical scheme_codes (PRD §11.1
 * step 4). ISIN is authoritative; otherwise alias exact-match, then fuzzy name.
 */
@Injectable()
export class SchemeNormaliser {
  constructor(
    @InjectRepository(Scheme) private readonly schemes: Repository<Scheme>,
  ) {}

  async normalise(statement: ParsedStatement): Promise<void> {
    const all = await this.schemes.find();
    const byIsin = new Map(all.filter((s) => s.isin).map((s) => [s.isin, s]));

    for (const folio of statement.folios) {
      for (const scheme of folio.schemes) {
        scheme.schemeCode = this.match(scheme.isin, scheme.rawName, all, byIsin);
      }
    }
  }

  private match(
    isin: string | null,
    rawName: string,
    all: Scheme[],
    byIsin: Map<string | null, Scheme>,
  ): string | null {
    if (isin && byIsin.has(isin)) return byIsin.get(isin)!.schemeCode;

    const target = canon(rawName);

    for (const s of all) {
      if (s.aliases.some((a) => canon(a) === target)) return s.schemeCode;
    }

    let best: { code: string; score: number } | null = null;
    for (const s of all) {
      const score = Math.max(
        similarity(target, canon(s.name)),
        ...s.aliases.map((a) => similarity(target, canon(a))),
      );
      if (!best || score > best.score) best = { code: s.schemeCode, score };
    }
    return best && best.score >= 0.5 ? best.code : null;
  }
}
