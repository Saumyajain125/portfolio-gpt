import { checkProvenance } from './provenance';
import { PiiRedactor, redactPii } from './pii';

describe('numeric provenance (L4a)', () => {
  it('passes when every figure is grounded in tool results', () => {
    const r = checkProvenance('Your XIRR is 22.47% on ₹2,08,323.40.', [
      '{"xirr_pct":22.47}',
      '{"total_value":208323.40}',
    ]);
    expect(r.unmatched).toEqual([]);
    expect(r.checked).toBe(2);
  });

  it('flags an invented figure', () => {
    const r = checkProvenance('The expense ratio is 1.90%.', ['{"total_value":208323.40}']);
    expect(r.unmatched).toEqual([1.9]);
  });
});

describe('PII redaction (L4b)', () => {
  it('redacts PAN, folio, and email in one pass', () => {
    const out = redactPii('PAN ABCDE1234F folio 12345678 / 90 mail a@b.com');
    expect(out).toContain('[REDACTED-PAN]');
    expect(out).toContain('[REDACTED-FOLIO]');
    expect(out).toContain('[REDACTED-EMAIL]');
    expect(out).not.toMatch(/ABCDE1234F/);
  });

  it('catches a PAN split across streamed chunks', () => {
    const r = new PiiRedactor();
    let out = '';
    for (const chunk of ['Your PAN is ABCD', 'E1234F, noted.']) out += r.push(chunk);
    out += r.flush();
    expect(out).not.toMatch(/ABCDE1234F/);
    expect(out).toContain('[REDACTED-PAN]');
  });

  /**
   * The redactor used to hold a fixed 24-character tail. Anything longer than
   * that straddling the emit boundary leaked: neither half matches on its own,
   * so the leading half went out unredacted. Cutting at whitespace instead makes
   * the held region as long as the token, whatever its length.
   */
  it('catches an email longer than the old fixed hold window', () => {
    const email = 'verylongaddress@subdomain.example.com'; // 37 chars
    const r = new PiiRedactor();
    let out = '';
    // One character at a time — the worst case for a boundary-sensitive scan.
    for (const ch of `Contact ${email} for details.`) out += r.push(ch);
    out += r.flush();

    expect(out).toContain('[REDACTED-EMAIL]');
    expect(out).not.toContain('verylongaddress');
    expect(out).not.toContain('subdomain.example.com');
  });

  it('catches a long folio number split across chunks', () => {
    const r = new PiiRedactor();
    let out = '';
    for (const chunk of ['Folio 1234', '5678901234567890 holds']) out += r.push(chunk);
    out += r.flush();
    expect(out).toContain('[REDACTED-FOLIO]');
    expect(out).not.toMatch(/\d{8,}/);
  });

  it('does not buffer without bound when no whitespace ever arrives', () => {
    const r = new PiiRedactor();
    // A single unbroken run has no safe cut point, so the redactor holds it —
    // but it must give up holding rather than accumulate the whole stream.
    let emittedBeforeFlush = 0;
    for (let i = 0; i < 100; i++) emittedBeforeFlush += r.push('abcdefghij').length;
    expect(emittedBeforeFlush).toBeGreaterThan(0);
    // What it does emit is still scanned: a digit run this long reads as a folio.
    const r2 = new PiiRedactor();
    let out = '';
    for (let i = 0; i < 100; i++) out += r2.push('0123456789');
    out += r2.flush();
    expect(out).not.toMatch(/\d{8,}/);
  });

  it('streams the same text a single-shot redaction would produce', () => {
    const text =
      'PAN ABCDE1234F, folio 12345678, mail someone@example.com, value 1,02,352.84.';
    const r = new PiiRedactor();
    let streamed = '';
    for (const ch of text) streamed += r.push(ch);
    streamed += r.flush();
    expect(streamed).toBe(redactPii(text));
  });
});
