'use client';

import { useEffect, useRef, useState } from 'react';
import { PARSE_ERROR_MESSAGES, type DocumentStatus, type ParseErrorCode } from 'shared';
import { encryptPassword } from '../lib/crypto';

interface StatusResponse {
  status: DocumentStatus;
  registrar: string | null;
  holdingsCount: number;
  warnings: { code: string; detail: string }[];
  errorCode: ParseErrorCode | null;
}

type Phase = 'idle' | 'uploading' | 'polling' | 'done' | 'error';

export function Upload({ onParsed }: { onParsed?: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => stopPolling(), []);

  function stopPolling() {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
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
        onParsed?.();
      } else if (s.status === 'FAILED') {
        stopPolling();
        setPhase('error');
        setMessage(
          s.errorCode
            ? PARSE_ERROR_MESSAGES[s.errorCode]
            : 'Parsing failed.',
        );
      }
    } catch {
      /* transient; next tick retries */
    }
  }

  const busy = phase === 'uploading' || phase === 'polling';

  return (
    <div className="border-b border-zinc-800 px-4 py-3">
      <form className="flex flex-wrap items-center gap-2" onSubmit={submit}>
        <label className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm hover:border-zinc-500">
          {file ? file.name : 'Choose CAS PDF'}
          <input
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Statement password"
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          disabled={!file || !password || busy}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium disabled:opacity-40"
        >
          {phase === 'uploading'
            ? 'Uploading…'
            : phase === 'polling'
              ? `Parsing${status?.status ? ` (${status.status.toLowerCase()})` : '…'}`
              : 'Upload'}
        </button>

        {phase === 'done' && status && (
          <span className="text-sm text-emerald-400">
            ✓ {status.registrar} statement parsed — {status.holdingsCount} holdings
            {status.warnings.length > 0 &&
              ` (${status.warnings.length} warning${status.warnings.length > 1 ? 's' : ''})`}
          </span>
        )}
        {phase === 'error' && (
          <span className="text-sm text-red-400">{message}</span>
        )}
      </form>
      {phase === 'done' && status && status.warnings.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-xs text-amber-400">
          {status.warnings.map((w, i) => (
            <li key={i}>{w.detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
