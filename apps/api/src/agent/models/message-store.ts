import {
  mapChatMessagesToStoredMessages,
  mapStoredMessagesToChatMessages,
  type BaseMessage,
  type StoredMessage,
} from '@langchain/core/messages';

/** The `messages.role` column is CHECK-constrained to these two values. */
export type StoredRole = 'user' | 'assistant';

/**
 * Conversation persistence for LangChain messages.
 *
 * `messages.content` holds a `StoredMessage` ({type, data}) — LangChain's own
 * serialisation — so a conversation replays as the exact message objects the
 * graph produced. The `role` column is kept in sync for the CHECK constraint and
 * for the existing ordering/queries, but `type` inside the payload is the
 * authoritative one: 'tool' and 'human' both persist as role 'user', the way
 * tool_result blocks did under the Anthropic-native format.
 */
export function toStored(message: BaseMessage): {
  role: StoredRole;
  content: StoredMessage;
} {
  const [stored] = mapChatMessagesToStoredMessages([message]);
  return { role: stored.type === 'ai' ? 'assistant' : 'user', content: stored };
}

/**
 * Rebuild graph messages from persisted rows.
 *
 * Rows written before the LangGraph migration hold Anthropic-native content
 * (a string, or an array of text/tool_use/tool_result blocks) rather than a
 * StoredMessage. Those are converted rather than dropped, so conversations that
 * predate the change still replay instead of erroring at the model call.
 */
export function fromStored(
  rows: { role: string; content: unknown }[],
): BaseMessage[] {
  return mapStoredMessagesToChatMessages(
    rows.map((r) => (isStoredMessage(r.content) ? r.content : legacyToStored(r))),
  );
}

function isStoredMessage(content: unknown): content is StoredMessage {
  return (
    typeof content === 'object' &&
    content !== null &&
    'type' in content &&
    'data' in content
  );
}

/** True when a row is in the pre-LangGraph Anthropic block format. */
export function isLegacyContent(content: unknown): boolean {
  return !isStoredMessage(content);
}

type AnthropicBlock = {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: string;
};

function legacyToStored(row: { role: string; content: unknown }): StoredMessage {
  const { role, content } = row;

  if (typeof content === 'string') {
    return storedMessage(role === 'assistant' ? 'ai' : 'human', content);
  }

  const blocks = Array.isArray(content) ? (content as AnthropicBlock[]) : [];

  // A tool_result batch was persisted as role 'user'. Only the first result is
  // recoverable as a single ToolMessage; historically the loop emitted one block
  // per parallel call, so keep them all as separate tool messages is not possible
  // in one row — the first is the one the next turn actually needs for pairing.
  const toolResult = blocks.find((b) => b.type === 'tool_result');
  if (toolResult) {
    return {
      type: 'tool',
      data: {
        content: toolResult.content ?? '',
        tool_call_id: toolResult.tool_use_id ?? '',
        role: undefined,
        name: undefined,
        additional_kwargs: {},
      },
    };
  }

  const text = blocks
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('');

  if (role === 'assistant') {
    const toolCalls = blocks
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({
        id: b.id ?? '',
        name: b.name ?? '',
        args: (b.input ?? {}) as Record<string, unknown>,
      }));
    return {
      type: 'ai',
      data: {
        content: text,
        role: undefined,
        name: undefined,
        tool_call_id: undefined,
        additional_kwargs: { tool_calls: toolCalls },
      },
    };
  }

  return storedMessage('human', text);
}

function storedMessage(type: 'ai' | 'human', content: string): StoredMessage {
  return {
    type,
    data: {
      content,
      role: undefined,
      name: undefined,
      tool_call_id: undefined,
      additional_kwargs: {},
    },
  };
}

/** A turn begins at a human question; tool messages are role 'user' too. */
export function isTurnStart(row: { role: string; content: unknown }): boolean {
  if (isStoredMessage(row.content)) return row.content.type === 'human';
  return row.role === 'user' && typeof row.content === 'string';
}
