'use client';

import { useRef, useState } from 'react';
import { readSseStream } from '../lib/sse';

interface ToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  ms?: number;
  ok?: boolean;
}

interface Citation {
  docId: string;
  page: number | null;
  chunkId: string;
}

interface Message {
  role: 'user' | 'assistant';
  text: string;
  tools: ToolTrace[];
  citations: Citation[];
  stats?: string;
  error?: string;
}

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () =>
    requestAnimationFrame(() =>
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }),
    );

  // Mutate the last (assistant) message; append text, replace other fields.
  const patchLast = (fn: (m: Message) => Message) =>
    setMessages((m) => {
      const next = m.slice();
      next[next.length - 1] = fn(next[next.length - 1]);
      return next;
    });

  async function send() {
    const message = input.trim();
    if (!message || streaming) return;
    setInput('');
    setStreaming(true);
    setMessages((m) => [
      ...m,
      { role: 'user', text: message, tools: [], citations: [] },
      { role: 'assistant', text: '', tools: [], citations: [] },
    ]);
    scrollToBottom();

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, conversationId }),
      });
      if (!res.ok || !res.body) {
        patchLast((m) => ({ ...m, error: `Request failed (${res.status})` }));
        return;
      }
      for await (const { event, data } of readSseStream(res.body)) {
        if (event === 'token') {
          patchLast((m) => ({ ...m, text: m.text + data.text }));
          scrollToBottom();
        } else if (event === 'tool_start') {
          patchLast((m) => ({
            ...m,
            tools: [...m.tools, { id: data.id, name: data.name, args: data.args }],
          }));
          scrollToBottom();
        } else if (event === 'tool_end') {
          patchLast((m) => ({
            ...m,
            tools: m.tools.map((t) =>
              t.id === data.id ? { ...t, ms: data.ms, ok: data.ok } : t,
            ),
          }));
        } else if (event === 'citation') {
          patchLast((m) =>
            m.citations.some((c) => c.chunkId === data.chunkId)
              ? m
              : {
                  ...m,
                  citations: [
                    ...m.citations,
                    { docId: data.docId, page: data.page, chunkId: data.chunkId },
                  ],
                },
          );
        } else if (event === 'done') {
          setConversationId(data.conversationId);
          patchLast((m) => ({
            ...m,
            stats: `${data.iterations} step${data.iterations === 1 ? '' : 's'} · ${data.ms} ms · ${data.inputTokens} in / ${data.outputTokens} out`,
          }));
        } else if (event === 'error') {
          patchLast((m) => ({
            ...m,
            error: data.retryable
              ? `Something went wrong (${data.code}) — try again.`
              : `Request failed (${data.code}).`,
          }));
        }
      }
    } catch {
      patchLast((m) => ({ ...m, error: 'Connection lost — response incomplete.' }));
    } finally {
      setStreaming(false);
      scrollToBottom();
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <p className="pt-16 text-center text-sm text-zinc-500">
            Ask about your portfolio — try &ldquo;What is my XIRR on equity
            funds?&rdquo;
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex'}>
            <div
              className={
                m.role === 'user'
                  ? 'max-w-[80%] rounded-2xl bg-indigo-600 px-4 py-2'
                  : 'max-w-[85%] rounded-2xl bg-zinc-800 px-4 py-2'
              }
            >
              {m.tools.length > 0 && <ToolTracePanel tools={m.tools} />}
              <p className="whitespace-pre-wrap text-sm">
                {m.text}
                {m.role === 'assistant' &&
                  streaming &&
                  i === messages.length - 1 &&
                  m.text === '' &&
                  m.tools.length === 0 && (
                    <span className="inline-block h-4 w-2 animate-pulse bg-zinc-400 align-text-bottom" />
                  )}
              </p>
              {m.citations.length > 0 && <Citations citations={m.citations} />}
              {m.error && <p className="mt-1 text-xs text-red-400">{m.error}</p>}
              {m.stats && <p className="mt-1 text-xs text-zinc-500">{m.stats}</p>}
            </div>
          </div>
        ))}
      </div>
      <form
        className="flex gap-2 border-t border-zinc-800 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your portfolio…"
          className="flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </div>
  );
}

/** Source provenance for document-grounded claims (FR-16, FR-23). */
function Citations({ citations }: { citations: Citation[] }) {
  return (
    <div className="mt-2 border-t border-zinc-700 pt-2">
      <p className="mb-1 text-xs font-medium text-zinc-400">Sources</p>
      <ul className="space-y-0.5">
        {citations.map((c, i) => (
          <li key={c.chunkId} className="text-xs text-zinc-400">
            <span className="mr-1 rounded bg-zinc-700 px-1 font-mono text-zinc-300">
              {i + 1}
            </span>
            {c.docId}
            {c.page != null && <span className="text-zinc-500"> · p.{c.page}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Collapsible tool-call trace, collapsed by default (FR-15, Q-6). */
function ToolTracePanel({ tools }: { tools: ToolTrace[] }) {
  return (
    <details className="mb-2 rounded-lg bg-zinc-900/60 text-xs">
      <summary className="cursor-pointer select-none px-2 py-1 text-zinc-400">
        {tools.length} tool call{tools.length === 1 ? '' : 's'}
      </summary>
      <ul className="space-y-1 px-2 pb-2">
        {tools.map((t) => (
          <li key={t.id} className="font-mono text-zinc-300">
            <span className={t.ok === false ? 'text-red-400' : 'text-emerald-400'}>
              {t.ok === undefined ? '…' : t.ok ? '✓' : '✕'}
            </span>{' '}
            {t.name}
            <span className="text-zinc-500">({JSON.stringify(t.args)})</span>
            {t.ms !== undefined && <span className="text-zinc-500"> · {t.ms}ms</span>}
          </li>
        ))}
      </ul>
    </details>
  );
}
