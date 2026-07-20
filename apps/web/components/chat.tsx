'use client';

import { useRef, useState } from 'react';
import { readSseStream } from '../lib/sse';

interface Message {
  role: 'user' | 'assistant';
  text: string;
  stats?: string;
  error?: string;
}

export function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () =>
    requestAnimationFrame(() =>
      scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }),
    );

  async function send() {
    const message = input.trim();
    if (!message || streaming) return;
    setInput('');
    setStreaming(true);
    setMessages((m) => [
      ...m,
      { role: 'user', text: message },
      { role: 'assistant', text: '' },
    ]);
    scrollToBottom();

    const patchLast = (patch: Partial<Message>) =>
      setMessages((m) => {
        const next = m.slice();
        const last = next[next.length - 1];
        next[next.length - 1] = {
          ...last,
          ...patch,
          text: patch.text !== undefined ? last.text + patch.text : last.text,
        };
        return next;
      });

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      if (!res.ok || !res.body) {
        patchLast({ error: `Request failed (${res.status})` });
        return;
      }
      for await (const { event, data } of readSseStream(res.body)) {
        if (event === 'token') {
          patchLast({ text: data.text });
          scrollToBottom();
        } else if (event === 'done') {
          patchLast({
            stats: `${data.ms} ms · ${data.inputTokens} in / ${data.outputTokens} out`,
          });
        } else if (event === 'error') {
          patchLast({
            error: data.retryable
              ? `Something went wrong (${data.code}) — try again.`
              : `Request failed (${data.code}).`,
          });
        }
      }
    } catch {
      patchLast({ error: 'Connection lost — response incomplete.' });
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
          <div
            key={i}
            className={m.role === 'user' ? 'flex justify-end' : 'flex'}
          >
            <div
              className={
                m.role === 'user'
                  ? 'max-w-[80%] rounded-2xl bg-indigo-600 px-4 py-2'
                  : 'max-w-[80%] rounded-2xl bg-zinc-800 px-4 py-2'
              }
            >
              <p className="whitespace-pre-wrap text-sm">
                {m.text}
                {m.role === 'assistant' && streaming && i === messages.length - 1 && (
                  <span className="ml-1 inline-block h-4 w-2 animate-pulse bg-zinc-400 align-text-bottom" />
                )}
              </p>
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
