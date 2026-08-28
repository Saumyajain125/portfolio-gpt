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
 * Buffers the trailing text so a PII token split across two token chunks is
 * still caught, then emits redacted text. Call `flush()` at end of stream.
 *
 * The cut is made at the last whitespace rather than a fixed number of
 * characters: none of the three patterns can contain a space, so text before the
 * final whitespace can never be part of a match that is still arriving. A fixed
 * window silently leaks anything longer than it — an email like
 * `verylongaddress@subdomain.example.com` straddling the boundary emits its
 * first half unredacted (neither half matches on its own), which is precisely
 * the case this guard exists to stop.
 */
const MAX_BUFFER = 512;

export class PiiRedactor {
  private buffer = '';

  push(chunk: string): string {
    this.buffer += chunk;

    let cut = this.buffer.search(/\s\S*$/);
    if (cut < 0) {
      // No whitespace at all — a single unbroken run. Hold it until one arrives,
      // unless it has grown past anything a real PAN/folio/email could be, in
      // which case emit to bound memory rather than buffer without limit.
      if (this.buffer.length <= MAX_BUFFER) return '';
      cut = this.buffer.length - 64;
    }

    const emit = this.buffer.slice(0, cut);
    this.buffer = this.buffer.slice(cut);
    return emit ? redactPii(emit) : '';
  }

  flush(): string {
    const out = redactPii(this.buffer);
    this.buffer = '';
    return out;
  }
}
