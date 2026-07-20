import type { Response } from 'express';
import type { SseEventName, SseEventPayload } from 'shared';

/** Typed SSE writer — event names/payloads come from the shared contract. */
export class SseStream {
  constructor(private readonly res: Response) {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
  }

  send<N extends SseEventName>(event: N, data: SseEventPayload[N]): void {
    this.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  end(): void {
    this.res.end();
  }
}
