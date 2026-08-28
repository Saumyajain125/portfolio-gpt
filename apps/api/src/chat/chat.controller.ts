import {
  BadRequestException,
  Body,
  Controller,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Logger } from 'nestjs-pino';
import { chatRequestSchema } from 'shared';
import { AgentService } from '../agent/agent.service';
import type { AgentEmitter } from '../agent/agent.types';
import { ConversationService } from '../conversation/conversation.service';
import { PortfolioService } from '../portfolio/portfolio.service';
import { UsersService } from '../users/users.service';
import { SseStream } from './sse';

/**
 * The chat entrypoint: resolves the session user, runs the agent loop, streams
 * the SSE contract, and persists the turn. The loop and tools live elsewhere;
 * this controller only owns transport and persistence.
 */
@Controller('chat')
export class ChatController {
  constructor(
    private readonly agent: AgentService,
    private readonly conversations: ConversationService,
    private readonly portfolio: PortfolioService,
    private readonly users: UsersService,
    private readonly logger: Logger,
  ) {}

  // Denial-of-wallet cap: 30 questions/min per session-or-IP (Q-5).
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post()
  async chat(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: false }) res: Response,
  ): Promise<void> {
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());

    const user = await this.users.resolveFromRequest(req, res);
    const conversationId = await this.conversations.ensure(
      parsed.data.conversationId,
      user.id,
    );

    const sse = new SseStream(res);
    const emitter: AgentEmitter = {
      token: (text) => sse.send('token', { text }),
      toolStart: (id, name, args) =>
        sse.send('tool_start', { id, name, args: args as Record<string, unknown> }),
      toolEnd: (id, ms, ok) => sse.send('tool_end', { id, ms, ok }),
      citation: (docId, page, chunkId) =>
        sse.send('citation', { docId, page, chunkId }),
    };

    const started = Date.now();
    try {
      const [history, summary] = await Promise.all([
        this.conversations.history(conversationId),
        this.portfolio.summary(user.id),
      ]);

      const traceId =
        ((req as { id?: string }).id ??
          (req.headers['x-request-id'] as string)) ||
        conversationId;

      const result = await this.agent.run({
        userId: user.id,
        conversationId,
        traceId,
        question: parsed.data.message,
        history,
        asOf: summary.asOf,
        emitter,
      });

      await this.conversations.persistTurn(
        conversationId,
        result,
        Date.now() - started,
      );

      sse.send('done', {
        conversationId,
        iterations: result.iterations,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        ms: Date.now() - started,
      });
    } catch (err) {
      this.logger.error({ err }, 'chat run failed');
      sse.send('error', { code: 'PROVIDER_ERROR', retryable: true });
    } finally {
      sse.end();
    }
  }
}
