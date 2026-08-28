'use client';

import { useRef, useState } from 'react';
import { readSseStream } from '../lib/sse';
import {
  AlertIcon,
  ChevronIcon,
  LogoMark,
  SendIcon,
  SparkIcon,
  SpinnerIcon,
  ToolIcon,
} from './icons';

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

/** Reference queries from PRD §6.2 — shown as one-tap starters on an empty chat. */
const STARTERS = [
  'What is my XIRR on equity funds?',
  'Break my portfolio down by category',
  'Which fund has grown the most?',
  'Compare my two flexicap funds',
];

export function Chat({
  hasPortfolio,
  onMenuClick,
  onUploadClick,
}: {
  hasPortfolio: boolean;
  onMenuClick: () => void;
  onUploadClick: () => void;
}) {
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

  async function send(text?: string) {
    const message = (text ?? input).trim();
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
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <button
          onClick={onMenuClick}
          aria-label="Open portfolio menu"
          className="rounded-lg p-1.5 text-muted transition-colors hover:bg-raised hover:text-ink lg:hidden"
        >
          <MenuGlyph />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-medium">Portfolio chat</h1>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[0.6875rem] text-muted sm:flex">
          <span
            className={`size-1.5 rounded-full ${
              hasPortfolio ? 'bg-gain' : 'bg-faint'
            }`}
          />
          {hasPortfolio ? 'Portfolio loaded' : 'No portfolio'}
        </span>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl px-4 py-6">
          {messages.length === 0 ? (
            <EmptyState
              hasPortfolio={hasPortfolio}
              onPick={(q) => void send(q)}
              onUploadClick={onUploadClick}
            />
          ) : (
            <div className="space-y-7">
              {messages.map((m, i) => (
                <MessageRow
                  key={i}
                  message={m}
                  awaiting={
                    streaming &&
                    i === messages.length - 1 &&
                    m.role === 'assistant' &&
                    m.text === ''
                  }
                />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 border-t border-line px-4 pt-3 pb-4">
        <form
          className="mx-auto max-w-3xl"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div className="flex items-end gap-2 rounded-2xl border border-line-strong bg-surface p-2 transition-colors focus-within:border-accent">
            {/* The invisible twin sizes the grid cell, so the textarea grows with
                its content without any measuring. */}
            <div className="grid max-h-40 min-w-0 flex-1 overflow-y-auto">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder="Ask about your portfolio…"
                className="col-start-1 row-start-1 resize-none overflow-hidden bg-transparent px-2 py-1.5 text-sm leading-relaxed outline-none placeholder:text-faint"
              />
              <span
                aria-hidden
                className="invisible col-start-1 row-start-1 px-2 py-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap"
              >
                {input + ' '}
              </span>
            </div>
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              aria-label="Send message"
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-raised disabled:text-faint"
            >
              {streaming ? (
                <SpinnerIcon className="size-4 animate-spin" />
              ) : (
                <SendIcon className="size-4" />
              )}
            </button>
          </div>
          <p className="mt-2 text-center text-[0.6875rem] text-faint">
            PortfolioGPT is an analysis tool, not an investment adviser.
          </p>
        </form>
      </div>
    </div>
  );
}

function MenuGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function EmptyState({
  hasPortfolio,
  onPick,
  onUploadClick,
}: {
  hasPortfolio: boolean;
  onPick: (q: string) => void;
  onUploadClick: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-2 pt-12 text-center sm:pt-20">
      <LogoMark className="size-11" />
      <h2 className="mt-4 text-xl font-semibold tracking-tight">
        Ask anything about your portfolio
      </h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted">
        Returns, allocation, and fund comparisons — every figure is computed from
        your statement, with the tool calls shown.
      </p>

      {hasPortfolio ? (
        <div className="mt-7 grid w-full max-w-lg gap-2 sm:grid-cols-2">
          {STARTERS.map((q) => (
            <button
              key={q}
              onClick={() => onPick(q)}
              className="group flex items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3 text-left text-[0.8125rem] leading-snug transition-colors hover:border-accent/50 hover:bg-raised"
            >
              <SparkIcon className="size-4 shrink-0 text-faint transition-colors group-hover:text-accent" />
              {q}
            </button>
          ))}
        </div>
      ) : (
        <button
          onClick={onUploadClick}
          className="mt-7 rounded-xl border border-line-strong bg-surface px-4 py-2.5 text-sm font-medium transition-colors hover:border-accent/60 hover:bg-raised"
        >
          Upload a statement to begin
        </button>
      )}
    </div>
  );
}

function MessageRow({
  message,
  awaiting,
}: {
  message: Message;
  awaiting: boolean;
}) {
  if (message.role === 'user') {
    return (
      <div className="animate-rise flex justify-end">
        <div className="max-w-[85%] min-w-0 rounded-2xl rounded-br-md border border-accent/25 bg-accent-soft px-4 py-2.5">
          <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
            {message.text}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-rise flex gap-3">
      <LogoMark className="mt-0.5 size-6 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2.5">
        {message.tools.length > 0 && <ToolTracePanel tools={message.tools} />}

        {(message.text || awaiting) && (
          <p className="text-[0.9375rem] leading-relaxed break-words whitespace-pre-wrap">
            {message.text}
            {awaiting && message.tools.length === 0 && <span className="caret" />}
          </p>
        )}

        {message.citations.length > 0 && <Citations citations={message.citations} />}

        {message.error && (
          <div className="flex items-start gap-2 rounded-xl border border-loss/30 bg-loss/10 px-3 py-2">
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-loss" />
            <p className="text-xs leading-relaxed">{message.error}</p>
          </div>
        )}

        {message.stats && (
          <p className="text-[0.6875rem] text-faint tnum">{message.stats}</p>
        )}
      </div>
    </div>
  );
}

/** Source provenance for document-grounded claims (FR-16, FR-23). */
function Citations({ citations }: { citations: Citation[] }) {
  return (
    <div className="w-fit max-w-full rounded-xl border border-line bg-surface/70 px-3 py-2.5">
      <p className="eyebrow">Sources</p>
      <ul className="mt-1.5 space-y-1">
        {citations.map((c, i) => (
          <li key={c.chunkId} className="flex items-baseline gap-2 text-xs">
            <span className="flex size-4 shrink-0 items-center justify-center rounded bg-raised font-mono text-[0.625rem] text-muted tnum">
              {i + 1}
            </span>
            <span className="min-w-0 truncate text-muted">{c.docId}</span>
            {c.page != null && (
              <span className="shrink-0 text-faint tnum">p.{c.page}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Collapsible tool-call trace, collapsed by default (FR-15, Q-6). */
function ToolTracePanel({ tools }: { tools: ToolTrace[] }) {
  const running = tools.some((t) => t.ok === undefined);
  const total = tools.reduce((s, t) => s + (t.ms ?? 0), 0);

  return (
    <details className="group w-fit max-w-full rounded-xl border border-line bg-surface/70 open:bg-surface">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-xs text-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
        <ChevronIcon className="size-3.5 shrink-0 text-faint transition-transform group-open:rotate-90" />
        {running ? (
          <SpinnerIcon className="size-3.5 shrink-0 animate-spin text-accent" />
        ) : (
          <ToolIcon className="size-3.5 shrink-0 text-faint" />
        )}
        <span className="font-medium">
          {running
            ? `Running ${tools[tools.length - 1].name}…`
            : `${tools.length} tool call${tools.length === 1 ? '' : 's'}`}
        </span>
        {!running && total > 0 && (
          <span className="text-faint tnum">· {total} ms</span>
        )}
      </summary>
      <ul className="space-y-1.5 border-t border-line px-3 py-2.5">
        {tools.map((t) => (
          <li key={t.id} className="flex items-baseline gap-2 text-xs">
            <StatusDot ok={t.ok} />
            <div className="min-w-0 flex-1">
              <span className="font-mono font-medium">{t.name}</span>
              <span className="ml-1 font-mono break-all text-faint">
                {JSON.stringify(t.args)}
              </span>
            </div>
            {t.ms !== undefined && (
              <span className="shrink-0 text-faint tnum">{t.ms} ms</span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function StatusDot({ ok }: { ok?: boolean }) {
  const color =
    ok === undefined ? 'bg-faint animate-pulse' : ok ? 'bg-gain' : 'bg-loss';
  return (
    <span
      className={`mt-1.5 size-1.5 shrink-0 rounded-full ${color}`}
      aria-label={ok === undefined ? 'running' : ok ? 'succeeded' : 'failed'}
    />
  );
}
