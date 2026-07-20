import type { SseEvent, SseEventName, SseEventPayload } from 'shared';

/**
 * Parse a fetch() SSE body into typed events (shared contract with the API).
 * EventSource can't POST, so we read the stream by hand.
 */
export async function* readSseStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const raw = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);

      let event: SseEventName | null = null;
      let data = '';
      for (const line of raw.split('\n')) {
        if (line.startsWith('event: ')) event = line.slice(7) as SseEventName;
        else if (line.startsWith('data: ')) data += line.slice(6);
      }
      if (event && data) {
        yield {
          event,
          data: JSON.parse(data) as SseEventPayload[typeof event],
        } as SseEvent;
      }
    }
  }
}
