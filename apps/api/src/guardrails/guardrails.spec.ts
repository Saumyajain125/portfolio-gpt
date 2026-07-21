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
});
