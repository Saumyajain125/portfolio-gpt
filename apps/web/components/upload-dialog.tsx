'use client';

import { useEffect, useRef, useState } from 'react';
import { PARSE_ERROR_MESSAGES, type DocumentStatus, type ParseErrorCode } from 'shared';
import { encryptPassword } from '../lib/crypto';
import {
  AlertIcon,
  CheckIcon,
  ChevronIcon,
  CloseIcon,
  DocIcon,
  ExternalIcon,
  LockIcon,
  SpinnerIcon,
  UploadIcon,
} from './icons';

interface StatusResponse {
  status: DocumentStatus;
  registrar: string | null;
  holdingsCount: number;
  warnings: { code: string; detail: string }[];
  errorCode: ParseErrorCode | null;
}

type Phase = 'idle' | 'uploading' | 'polling' | 'done' | 'error';

const PHASE_LABEL: Record<string, string> = {
  UPLOADED: 'Queued',
  PARSING: 'Reading statement',
  PARSED: 'Done',
};

export function UploadDialog({
  open,
  onClose,
  onParsed,
}: {
  open: boolean;
  onClose: () => void;
  onParsed: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => stopPolling(), []);

  // Escape closes, but never mid-parse — that would orphan the poll.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase !== 'uploading' && phase !== 'polling') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, phase, onClose]);

  function stopPolling() {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  }

  function reset() {
    stopPolling();
    setFile(null);
    setPassword('');
    setPhase('idle');
    setStatus(null);
    setMessage(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !password || phase === 'uploading' || phase === 'polling') return;
    setPhase('uploading');
    setStatus(null);
    setMessage(null);

    const form = new FormData();
    form.append('file', file);
    // Mask the password with the API's public key; fall back to plaintext (TLS
    // still protects it) only if WebCrypto is unavailable.
    const encrypted = await encryptPassword(password);
    if (encrypted) form.append('passwordEnc', encrypted.passwordEnc);
    else form.append('password', password);

    let documentId: string;
    try {
      const res = await fetch('/api/documents', { method: 'POST', body: form });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setPhase('error');
        setMessage(body.message ?? `Upload failed (${res.status}).`);
        return;
      }
      documentId = (await res.json()).documentId;
    } catch {
      setPhase('error');
      setMessage('Could not reach the server.');
      return;
    }

    setPassword(''); // never keep the password around client-side longer than needed
    setPhase('polling');
    pollRef.current = setInterval(() => void poll(documentId), 2000);
    void poll(documentId);
  }

  async function poll(documentId: string) {
    try {
      const res = await fetch(`/api/documents/${documentId}`);
      if (!res.ok) return;
      const s: StatusResponse = await res.json();
      setStatus(s);
      if (s.status === 'PARSED') {
        stopPolling();
        setPhase('done');
        onParsed();
      } else if (s.status === 'FAILED') {
        stopPolling();
        setPhase('error');
        setMessage(s.errorCode ? PARSE_ERROR_MESSAGES[s.errorCode] : 'Parsing failed.');
      }
    } catch {
      /* transient; next tick retries */
    }
  }

  function pickFile(f: File | null) {
    if (!f) return;
    setFile(f);
    if (phase === 'error') {
      setPhase('idle');
      setMessage(null);
    }
  }

  if (!open) return null;

  const busy = phase === 'uploading' || phase === 'polling';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div
        className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
        onClick={() => !busy && onClose()}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Upload consolidated account statement"
        className="animate-rise relative w-full max-w-md rounded-t-2xl border border-line bg-surface p-5 shadow-2xl shadow-black/50 sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight">Upload your CAS</h2>
            <p className="mt-0.5 text-xs text-faint">
              CAMS or KFintech consolidated account statement, PDF.
            </p>
          </div>
          <button
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="-mt-1 -mr-1 rounded-lg p-1.5 text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-40"
          >
            <CloseIcon className="size-5" />
          </button>
        </div>

        {phase === 'done' && status ? (
          <div className="mt-5">
            <div className="flex items-start gap-3 rounded-card border border-gain/30 bg-gain/10 p-3.5">
              <CheckIcon className="mt-0.5 size-5 shrink-0 text-gain" />
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {status.registrar} statement parsed
                </p>
                <p className="mt-0.5 text-xs text-muted tnum">
                  {status.holdingsCount} holding
                  {status.holdingsCount === 1 ? '' : 's'} imported
                </p>
              </div>
            </div>

            {status.warnings.length > 0 && (
              <div className="mt-3 rounded-card border border-warn/25 bg-warn/[0.07] p-3.5">
                <div className="flex items-center gap-2">
                  <AlertIcon className="size-4 shrink-0 text-warn" />
                  <p className="text-xs font-medium text-warn">
                    {status.warnings.length} warning
                    {status.warnings.length === 1 ? '' : 's'}
                  </p>
                </div>
                <ul className="mt-2 space-y-1 pl-6">
                  {status.warnings.map((w, i) => (
                    <li
                      key={i}
                      className="list-disc text-xs leading-relaxed text-muted"
                    >
                      {w.detail}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-4 flex gap-2">
              <button
                onClick={reset}
                className="flex-1 rounded-xl border border-line-strong bg-raised px-3 py-2.5 text-sm font-medium transition-colors hover:bg-overlay"
              >
                Upload another
              </button>
              <button
                onClick={onClose}
                className="flex-1 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
              >
                Start asking
              </button>
            </div>
          </div>
        ) : (
          <form className="mt-5 space-y-3" onSubmit={submit}>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (!busy) pickFile(e.dataTransfer.files?.[0] ?? null);
              }}
              onClick={() => !busy && fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center rounded-card border border-dashed px-4 py-7 text-center transition-colors ${
                dragging
                  ? 'border-accent bg-accent-soft'
                  : file
                    ? 'border-line-strong bg-raised'
                    : 'border-line-strong bg-raised/40 hover:border-accent/60 hover:bg-raised'
              } ${busy ? 'pointer-events-none opacity-60' : ''}`}
            >
              {file ? (
                <>
                  <DocIcon className="size-6 text-accent" />
                  <p className="mt-2 max-w-full truncate text-sm font-medium">
                    {file.name}
                  </p>
                  <p className="mt-0.5 text-xs text-faint tnum">
                    {(file.size / 1024 / 1024).toFixed(2)} MB · click to replace
                  </p>
                </>
              ) : (
                <>
                  <UploadIcon className="size-6 text-faint" />
                  <p className="mt-2 text-sm font-medium">
                    Drop your PDF here, or click to browse
                  </p>
                  <p className="mt-0.5 text-xs text-faint">
                    The file is deleted from storage after 24 hours.
                  </p>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
              />
            </div>

            <div>
              <div className="flex items-center gap-2 rounded-xl border border-line-strong bg-raised px-3 focus-within:border-accent">
                <LockIcon className="size-4 shrink-0 text-faint" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Statement password"
                  disabled={busy}
                  className="w-full bg-transparent py-2.5 text-sm outline-none placeholder:text-faint disabled:opacity-60"
                />
              </div>
              <p className="mt-1.5 px-1 text-[0.6875rem] leading-relaxed text-faint">
                Encrypted in your browser before it is sent, held in memory only
                while parsing, and never stored.
              </p>
            </div>

            {phase === 'error' && message && (
              <div className="flex items-start gap-2.5 rounded-card border border-loss/30 bg-loss/10 p-3">
                <AlertIcon className="mt-0.5 size-4 shrink-0 text-loss" />
                <p className="text-xs leading-relaxed text-ink">{message}</p>
              </div>
            )}

            <HowToGetCas />

            <button
              type="submit"
              disabled={!file || !password || busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy && <SpinnerIcon className="size-4 animate-spin" />}
              {phase === 'uploading'
                ? 'Uploading…'
                : phase === 'polling'
                  ? `${PHASE_LABEL[status?.status ?? ''] ?? 'Parsing'}…`
                  : 'Upload and parse'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * Where the file actually comes from. "Consolidated account statement" is a
 * specific document from a specific place, and someone who has never requested
 * one has no way to guess that it arrives by email rather than downloading from
 * a fund house — the upload box on its own is a dead end for them.
 */
function HowToGetCas() {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-card border border-line bg-raised/40">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-medium text-muted transition-colors hover:text-ink"
      >
        <ChevronIcon
          className={`size-3.5 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
        />
        Don&rsquo;t have a CAS? Here&rsquo;s how to get one
      </button>

      {open && (
        <div className="space-y-3 border-t border-line px-3 py-3 text-xs leading-relaxed text-muted">
          <div>
            <p className="font-medium text-ink">
              CAMS + KFintech, all fund houses
            </p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-4">
              <li>
                Open{' '}
                <a
                  href="https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement"
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  camsonline.com
                  <ExternalIcon className="size-3" />
                </a>
              </li>
              <li>
                Choose <span className="text-ink">Statement Type: Detailed</span>{' '}
                — it includes your transaction history, which a summary does not.
              </li>
              <li>
                Set the period from <span className="text-ink">01-Jan-1990</span>{' '}
                to today to get everything.
              </li>
              <li>
                Enter your email and set a password — that password is the one you
                type above.
              </li>
              <li>The PDF arrives by email in a few minutes.</li>
            </ol>
          </div>

          <p className="border-t border-line pt-2.5">
            <span className="font-medium text-ink">Summary works too</span>, but it
            lists only current positions — no transaction history, so returns
            (XIRR) and invested amounts can&rsquo;t be calculated from it.
          </p>
        </div>
      )}
    </div>
  );
}
