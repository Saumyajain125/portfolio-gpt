import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Conversation, Message, ToolCallRow } from '../database/entities';
import type { AgentRunResult } from '../agent/agent.types';
import type { ProviderMessage } from '../agent/providers/provider.interface';

const MAX_TURNS = 10; // history trimmed to the last 10 turns (FR-18)

@Injectable()
export class ConversationService {
  constructor(
    @InjectRepository(Conversation)
    private readonly conversations: Repository<Conversation>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    @InjectRepository(ToolCallRow)
    private readonly toolCalls: Repository<ToolCallRow>,
  ) {}

  /** Resolve an existing owned conversation or create a new one. */
  async ensure(conversationId: string | undefined, userId: string): Promise<string> {
    if (conversationId) {
      const existing = await this.conversations.findOne({
        where: { id: conversationId },
      });
      if (!existing) throw new NotFoundException('Conversation not found.');
      if (existing.userId !== userId) throw new ForbiddenException();
      return existing.id;
    }
    const created = await this.conversations.save(
      this.conversations.create({ userId }),
    );
    return created.id;
  }

  /** Prior messages in provider format, trimmed to the last MAX_TURNS turns. */
  async history(conversationId: string): Promise<ProviderMessage[]> {
    const rows = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
    });

    // A turn begins at a human question: a user message with plain string content
    // (tool_result messages are role 'user' but carry array content).
    const turnStarts = rows
      .map((r, i) => ({ i, r }))
      .filter(({ r }) => r.role === 'user' && typeof r.content === 'string')
      .map(({ i }) => i);
    const from =
      turnStarts.length > MAX_TURNS
        ? turnStarts[turnStarts.length - MAX_TURNS]
        : 0;

    return rows.slice(from).map((r) => ({ role: r.role, content: r.content }));
  }

  /** Persist a completed turn: provider messages + tool_call rows (§16.4). */
  async persistTurn(
    conversationId: string,
    result: AgentRunResult,
    latencyMs: number,
  ): Promise<void> {
    let lastAssistantId: string | null = null;
    const total = result.turnMessages.length;

    for (let i = 0; i < total; i++) {
      const m = result.turnMessages[i];
      const isFinal = i === total - 1 && m.role === 'assistant';
      const saved = await this.messages.save(
        this.messages.create({
          conversationId,
          role: m.role,
          content: m.content,
          inputTokens: isFinal ? result.inputTokens : null,
          outputTokens: isFinal ? result.outputTokens : null,
          latencyMs: isFinal ? latencyMs : null,
        }),
      );
      if (m.role === 'assistant') lastAssistantId = saved.id;
    }

    if (lastAssistantId && result.toolCalls.length) {
      await this.toolCalls.save(
        result.toolCalls.map((tc) =>
          this.toolCalls.create({
            messageId: lastAssistantId!,
            seq: tc.seq,
            toolName: tc.name,
            args: tc.args,
            resultBytes: tc.resultBytes,
            latencyMs: tc.latencyMs,
            ok: tc.ok,
            errorCode: tc.errorCode ?? null,
          }),
        ),
      );
    }
  }

  /** Replay payload for GET /api/conversations/:id. */
  async replay(conversationId: string, userId: string) {
    const conv = await this.conversations.findOne({
      where: { id: conversationId },
    });
    if (!conv) throw new NotFoundException('Conversation not found.');
    if (conv.userId !== userId) throw new ForbiddenException();

    const messages = await this.messages.find({
      where: { conversationId },
      order: { createdAt: 'ASC' },
    });
    const toolCalls = messages.length
      ? await this.toolCalls.find({
          where: messages.map((m) => ({ messageId: m.id })),
          order: { seq: 'ASC' },
        })
      : [];
    return { messages, toolCalls };
  }
}
