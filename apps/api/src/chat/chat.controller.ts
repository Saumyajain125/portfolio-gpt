import {
  BadRequestException,
  Body,
  Controller,
  Inject,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { Logger } from 'nestjs-pino';
import { chatRequestSchema } from 'shared';
import {
  AGENT_PROVIDER,
  type AgentProvider,
} from '../agent/providers/provider.interface';
import { SseStream } from './sse';

/**
 * Phase 0 walking skeleton: streams a model response end to end over SSE.
 * The real agent loop (tools + guards) replaces the provider call in Phase 2;
 * the SSE contract and transport stay exactly as they are here.
 */
const SKELETON_SYSTEM_PROMPT =
  'You are PortfolioGPT, an assistant for analysing Indian mutual fund ' +
  'portfolios. Tools and portfolio data are not wired up yet — say so briefly ' +
  'if asked about specific holdings. Never give investment advice.';

@Controller('chat')
export class ChatController {
  constructor(
    @Inject(AGENT_PROVIDER) private readonly provider: AgentProvider,
    private readonly logger: Logger,
  ) {}

  @Post()
  async chat(@Body() body: unknown, @Res() res: Response): Promise<void> {
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.flatten());
    }

    const sse = new SseStream(res);
    const started = Date.now();
    try {
      let usage = { inputTokens: 0, outputTokens: 0 };
      for await (const event of this.provider.stream({
        system: SKELETON_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: parsed.data.message }],
      })) {
        if (event.type === 'text_delta') {
          sse.send('token', { text: event.text });
        } else if (event.type === 'message_end') {
          usage = event.usage;
        }
      }
      sse.send('done', {
        iterations: 1,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        ms: Date.now() - started,
      });
    } catch (err) {
      this.logger.error({ err }, 'chat stream failed');
      sse.send('error', { code: 'PROVIDER_ERROR', retryable: true });
    } finally {
      sse.end();
    }
  }
}
