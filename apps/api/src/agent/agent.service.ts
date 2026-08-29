import { Inject, Injectable } from '@nestjs/common';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage } from '@langchain/core/messages';
import { Logger } from 'nestjs-pino';
import { checkProvenance } from '../guardrails/provenance';
import { PiiRedactor } from '../guardrails/pii';
import { ThinkingFilter } from '../guardrails/thinking';
import { ToolRegistry } from '../tools/tool-registry.service';
import type { AgentRunOptions, AgentRunResult } from './agent.types';
import {
  buildAgentGraph,
  MAX_ITERATIONS,
  RECURSION_LIMIT,
  textOf,
} from './graph/agent.graph';
import { CHAT_MODEL } from './models/chat-model.token';
import { systemPrompt } from './system-prompt';

export { MAX_ITERATIONS };

/**
 * Drives the LangGraph agent (see graph/agent.graph.ts) and owns everything
 * around a turn that is not control flow: the system prompt, PII redaction on
 * the outbound token stream (L4b), numeric provenance on the answer (L4a), and
 * the result shape the controller and the eval harness consume.
 *
 * The signature is unchanged from the pre-LangGraph implementation so callers
 * and the eval harness are unaffected by the swap.
 */
@Injectable()
export class AgentService {
  /** Turns whose answer contained a figure absent from tool results (L4a). */
  private unmatchedFigureTurns = 0;

  constructor(
    @Inject(CHAT_MODEL) private readonly model: BaseChatModel,
    private readonly tools: ToolRegistry,
    private readonly logger: Logger,
  ) {}

  get unmatchedFigureCount(): number {
    return this.unmatchedFigureTurns;
  }

  async run(opts: AgentRunOptions): Promise<AgentRunResult> {
    // L4b: redact any PAN / folio / email before it reaches the client.
    const redactor = new PiiRedactor();
    // Some models stream reasoning inline as <thinking>…</thinking>.
    const thinking = new ThinkingFilter();
    const question = new HumanMessage(opts.question);

    const graph = buildAgentGraph({
      model: this.model,
      tools: this.tools,
      ctx: {
        userId: opts.userId,
        conversationId: opts.conversationId,
        traceId: opts.traceId,
      },
      emitter: opts.emitter,
      redactor,
      thinking,
      system: systemPrompt(opts.asOf),
      signal: opts.signal,
    });

    const final = await graph.invoke(
      { messages: [...opts.history, question] },
      { recursionLimit: RECURSION_LIMIT },
    );

    const tail = redactor.push(thinking.flush()) + redactor.flush();
    if (tail) opts.emitter.token(tail);

    const aborted = opts.signal?.aborted ?? false;
    const finalText = aborted ? '' : textOf(final.messages.at(-1) ?? { content: '' });

    // The turn's own messages: everything the graph appended after the history,
    // with the question at the front (the controller persists exactly this).
    const turnMessages = [question, ...final.messages.slice(opts.history.length + 1)];

    // L4a: numeric provenance — flag any figure in the answer that isn't grounded
    // in a tool result this turn. Signal only; never blocks (GUARDRAILS.md).
    const provenance = checkProvenance(finalText, final.toolResults);
    if (provenance.unmatched.length > 0) {
      this.unmatchedFigureTurns++;
      this.logger.warn(
        { traceId: opts.traceId, unmatched: provenance.unmatched },
        'answer contains figures not found in tool results',
      );
    }

    return {
      finalText,
      aborted,
      turnMessages,
      toolCalls: final.toolCalls,
      toolResults: final.toolResults,
      iterations: final.iterations,
      inputTokens: final.inputTokens,
      outputTokens: final.outputTokens,
    };
  }
}
