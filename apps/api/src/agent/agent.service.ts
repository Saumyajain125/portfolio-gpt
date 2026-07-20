import { Inject, Injectable } from '@nestjs/common';
import { ToolRegistry } from '../tools/tool-registry.service';
import type { AgentRunOptions, AgentRunResult, ToolCallRecord } from './agent.types';
import {
  AGENT_PROVIDER,
  type AgentProvider,
  type ProviderMessage,
  type ToolCall,
  type ToolResult,
} from './providers/provider.interface';
import { systemPrompt } from './system-prompt';

/** Guard 3 — max tool round-trips per question before a forced answer (FR-14). */
export const MAX_ITERATIONS = 8;

/**
 * The hand-written orchestration loop (AD-1). No framework: context assembly,
 * provider streaming, and the four guards are explicit here.
 *   Guard 1 — arg validation (in ToolRegistry.dispatch): invalid args become a
 *             typed tool result the model can self-correct from, never a 500.
 *   Guard 2 — ownership scoping (in the handlers): userId is bound from the
 *             session, never from model args.
 *   Guard 3 — iteration cap: after MAX_ITERATIONS tool round-trips, one final
 *             call is made WITHOUT tools so the model must answer.
 *   Guard 4 — message assembly (in the provider): every appended message is in
 *             the provider's exact shape (tool_use ↔ tool_result pairing).
 */
@Injectable()
export class AgentService {
  constructor(
    @Inject(AGENT_PROVIDER) private readonly provider: AgentProvider,
    private readonly tools: ToolRegistry,
  ) {}

  async run(opts: AgentRunOptions): Promise<AgentRunResult> {
    const system = systemPrompt(opts.asOf);
    const specs = this.tools.specs();
    const ctx = {
      userId: opts.userId,
      conversationId: opts.conversationId,
      traceId: opts.traceId,
    };

    const userMessage: ProviderMessage = { role: 'user', content: opts.question };
    const messages: ProviderMessage[] = [...opts.history, userMessage];
    const turnMessages: ProviderMessage[] = [userMessage];

    const toolCallRecords: ToolCallRecord[] = [];
    let iterations = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let finalText = '';

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const offerTools = iterations < MAX_ITERATIONS;

      let text = '';
      const toolCalls: ToolCall[] = [];
      for await (const ev of this.provider.stream({
        system,
        messages,
        tools: offerTools ? specs : undefined,
      })) {
        if (ev.type === 'text_delta') {
          text += ev.text;
          opts.emitter.token(ev.text);
        } else if (ev.type === 'tool_use') {
          toolCalls.push({ id: ev.id, name: ev.name, input: ev.input });
        } else if (ev.type === 'message_end') {
          inputTokens += ev.usage.inputTokens;
          outputTokens += ev.usage.outputTokens;
        }
      }

      // No tools requested (or none offered) → this is the final answer.
      if (toolCalls.length === 0) {
        finalText = text;
        const assistant = this.provider.assistantMessage(text, []);
        messages.push(assistant);
        turnMessages.push(assistant);
        break;
      }

      // Append the assistant turn (Guard 4), then execute each tool call.
      const assistant = this.provider.assistantMessage(text, toolCalls);
      messages.push(assistant);
      turnMessages.push(assistant);

      const results: ToolResult[] = [];
      for (const call of toolCalls) {
        opts.emitter.toolStart(call.id, call.name, call.input);
        const started = Date.now();
        const outcome = await this.tools.dispatch(call.name, call.input, ctx);
        const latencyMs = Date.now() - started;
        opts.emitter.toolEnd(call.id, latencyMs, outcome.ok);

        // Retrieved chunks surface as citations (FR-16/FR-23): provenance for
        // the sources this answer is grounded in.
        if (call.name === 'search_documents' && outcome.ok && Array.isArray(outcome.result)) {
          for (const chunk of outcome.result as {
            doc_id: string;
            page_no: number | null;
            chunk_id: string;
          }[]) {
            opts.emitter.citation(chunk.doc_id, chunk.page_no, chunk.chunk_id);
          }
        }

        const content = JSON.stringify(outcome.result);
        results.push({ id: call.id, content, isError: !outcome.ok });
        toolCallRecords.push({
          seq: toolCallRecords.length,
          name: call.name,
          args: call.input,
          ok: outcome.ok,
          errorCode: outcome.errorCode,
          latencyMs,
          resultBytes: content.length,
        });
      }

      const toolResultMessage = this.provider.toolResultMessage(results);
      messages.push(toolResultMessage);
      turnMessages.push(toolResultMessage);
      iterations++;
    }

    return {
      finalText,
      turnMessages,
      toolCalls: toolCallRecords,
      iterations,
      inputTokens,
      outputTokens,
    };
  }
}
