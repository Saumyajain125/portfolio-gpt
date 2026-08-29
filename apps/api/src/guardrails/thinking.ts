/**
 * Strip inline reasoning blocks from the outbound token stream.
 *
 * Some Bedrock models — Nova in particular — emit chain-of-thought as ordinary
 * text wrapped in `<thinking>…</thinking>` rather than as a separate content
 * block, so it streams straight to the user ahead of the answer. Beyond looking
 * broken, that reasoning restates portfolio figures outside the tool-result
 * path, which is exactly the text the L4a provenance check is meant to police.
 *
 * Applied before PII redaction so anything inside a thinking block is dropped
 * rather than merely redacted.
 */
const OPEN = '<thinking>';
const CLOSE = '</thinking>';

export class ThinkingFilter {
  private inside = false;
  /** Holds a partial tag straddling two chunks. */
  private pending = '';

  push(chunk: string): string {
    let text = this.pending + chunk;
    this.pending = '';
    let out = '';

    for (;;) {
      if (this.inside) {
        const end = text.indexOf(CLOSE);
        if (end === -1) {
          // Keep only enough tail to complete a split closing tag.
          this.pending = tailOf(text, CLOSE);
          return out;
        }
        text = text.slice(end + CLOSE.length);
        this.inside = false;
        continue;
      }

      const start = text.indexOf(OPEN);
      if (start === -1) {
        const tail = tailOf(text, OPEN);
        out += text.slice(0, text.length - tail.length);
        this.pending = tail;
        return out;
      }
      out += text.slice(0, start);
      text = text.slice(start + OPEN.length);
      this.inside = true;
    }
  }

  /** Emit anything held back. An unclosed block is dropped, not leaked. */
  flush(): string {
    const rest = this.inside ? '' : this.pending;
    this.pending = '';
    this.inside = false;
    return rest;
  }
}

/** Longest suffix of `text` that is also a proper prefix of `tag`. */
function tailOf(text: string, tag: string): string {
  const max = Math.min(text.length, tag.length - 1);
  for (let n = max; n > 0; n--) {
    if (tag.startsWith(text.slice(text.length - n))) return text.slice(text.length - n);
  }
  return '';
}
