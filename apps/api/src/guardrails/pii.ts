/**
 * Streaming-safe PII scan (GUARDRAILS.md L4b). The model should never surface a
 * PAN, folio number, or email — the parser discards them at extraction (§17.3),
 * so any that appear are a leak. We redact on the token stream. The scan buffers
 * only a small window so it never delays the first token past the p95 target.
 */
const PAN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
// Folio numbers: 8+ digit runs, optionally with a "/NN" suffix, as printed on a CAS.
const FOLIO = /\b\d{8,}(?:\s*\/\s*\d{1,3})?\b/g;

export function redactPii(text: string): string {
  return text
    .replace(PAN, '[REDACTED-PAN]')
    .replace(EMAIL, '[REDACTED-EMAIL]')
    .replace(FOLIO, '[REDACTED-FOLIO]');
}

/**
 * Buffers a short prefix so a PII token split across two token chunks is still
 * caught, then emits redacted text. Call `flush()` at end of stream.
 */
export class PiiRedactor {
  private buffer = '';
  private readonly hold = 24; // keep enough tail to span a split PAN/folio/email

  push(chunk: string): string {
    this.buffer += chunk;
    if (this.buffer.length <= this.hold) return '';
    const emit = this.buffer.slice(0, this.buffer.length - this.hold);
    this.buffer = this.buffer.slice(this.buffer.length - this.hold);
    return redactPii(emit);
  }

  flush(): string {
    const out = redactPii(this.buffer);
    this.buffer = '';
    return out;
  }
}
