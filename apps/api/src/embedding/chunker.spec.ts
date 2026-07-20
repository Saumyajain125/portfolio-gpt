import {
  chunkDocument,
  estimateTokens,
  MAX_TOKENS,
  TARGET_TOKENS,
} from './chunker';

const doc = `<!-- page: 1 -->
# Fund Overview

HDFC Flexi Cap Fund is an open-ended dynamic equity scheme investing across
market capitalisations.

# Expense Ratio

The total expense ratio (TER) of the regular plan is 1.48% per annum.

<!-- page: 2 -->
# Benchmark

The fund is benchmarked against the NIFTY 500 Total Returns Index.`;

describe('chunkDocument', () => {
  const chunks = chunkDocument(doc);

  it('splits on heading boundaries', () => {
    const titles = chunks.map((c) => c.sectionTitle);
    expect(titles).toEqual(
      expect.arrayContaining(['Fund Overview', 'Expense Ratio', 'Benchmark']),
    );
  });

  it('keeps each section together and carries its content', () => {
    const ter = chunks.find((c) => c.sectionTitle === 'Expense Ratio');
    expect(ter?.content).toContain('1.48%');
  });

  it('tracks page numbers from page markers', () => {
    const benchmark = chunks.find((c) => c.sectionTitle === 'Benchmark');
    expect(benchmark?.pageNo).toBe(2);
    const overview = chunks.find((c) => c.sectionTitle === 'Fund Overview');
    expect(overview?.pageNo).toBe(1);
  });

  it('respects the max-token cap even for a huge section', () => {
    const huge = `# Big\n\n${'word '.repeat(MAX_TOKENS * 4)}`;
    const out = chunkDocument(huge);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((c) => estimateTokens(c.content) <= MAX_TOKENS + 1)).toBe(true);
  });

  it('packs small paragraphs up toward the target size', () => {
    const many = `# S\n\n${Array.from({ length: 20 }, (_, i) => `Paragraph number ${i} with some filler text.`).join('\n\n')}`;
    const out = chunkDocument(many);
    expect(out.every((c) => estimateTokens(c.content) <= TARGET_TOKENS + 50)).toBe(true);
  });
});
