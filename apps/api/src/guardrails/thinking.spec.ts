import { ThinkingFilter } from './thinking';

/** Feed a whole string one character at a time — the worst case for a scanner. */
function stream(text: string): string {
  const f = new ThinkingFilter();
  let out = '';
  for (const ch of text) out += f.push(ch);
  return out + f.flush();
}

/**
 * Nova streams chain-of-thought as ordinary text in `<thinking>…</thinking>`
 * rather than a separate content block, so without this it renders to the user
 * ahead of the answer — and restates portfolio figures outside the tool-result
 * path the provenance check polices.
 */
describe('ThinkingFilter', () => {
  it('removes a thinking block observed from Nova', () => {
    const out = stream(
      '<thinking> The user wants their holdings. I should call get_holdings. </thinking>' +
        'You hold 8 funds worth 12,38,844.88 INR.',
    );
    expect(out).toBe('You hold 8 funds worth 12,38,844.88 INR.');
  });

  it('handles tags split across chunk boundaries', () => {
    const f = new ThinkingFilter();
    let out = '';
    for (const c of ['before <think', 'ing>hidden</think', 'ing>after']) out += f.push(c);
    out += f.flush();
    expect(out).toBe('before after');
  });

  it('passes text through untouched when there is no thinking block', () => {
    expect(stream('You hold 8 funds worth 12,38,844.88 INR.')).toBe(
      'You hold 8 funds worth 12,38,844.88 INR.',
    );
  });

  it('removes several blocks in one stream', () => {
    expect(stream('a<thinking>x</thinking>b<thinking>y</thinking>c')).toBe('abc');
  });

  /** A truncated block must not spill its contents on flush. */
  it('drops an unclosed block rather than leaking it', () => {
    expect(stream('visible<thinking>never closed')).toBe('visible');
  });

  it('does not emit a partial tag held at the boundary', () => {
    const f = new ThinkingFilter();
    expect(f.push('text<think')).toBe('text');
    expect(f.push('ing>secret</thinking>done')).toBe('done');
  });

  it('leaves lone angle brackets alone', () => {
    expect(stream('units < 100 and value > 50')).toBe('units < 100 and value > 50');
  });
});
