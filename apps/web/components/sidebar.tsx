'use client';

import { useState } from 'react';
import { formatINR, formatINRCompact } from 'shared';
import {
  allocation,
  categoryColor,
  formatAsOf,
  type PortfolioState,
} from '../lib/portfolio';
import { CloseIcon, LogoMark, SparkIcon, SpinnerIcon, UploadIcon } from './icons';

interface SidebarProps {
  portfolio: PortfolioState;
  loading: boolean;
  onUploadClick: () => void;
  onDemoLoaded: () => void;
  /** Mobile drawer: undefined on desktop, where the sidebar is always visible. */
  onClose?: () => void;
}

export function Sidebar({
  portfolio,
  loading,
  onUploadClick,
  onDemoLoaded,
  onClose,
}: SidebarProps) {
  const [seeding, setSeeding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const hasPortfolio = portfolio.holdings.length > 0;
  const buckets = allocation(portfolio);

  async function loadDemo() {
    setSeeding(true);
    try {
      await fetch('/api/demo/seed', { method: 'POST' });
      onDemoLoaded();
    } finally {
      setSeeding(false);
    }
  }

  async function removeDemo() {
    setRemoving(true);
    try {
      await fetch('/api/demo', { method: 'DELETE' });
      onDemoLoaded(); // same refresh; the portfolio just went back to empty
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="flex h-full w-full flex-col bg-surface">
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
        <LogoMark className="size-7 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[0.9375rem] leading-tight font-semibold tracking-tight">
            PortfolioGPT
          </p>
          <p className="truncate text-[0.6875rem] text-faint">
            Numbers computed, not generated
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="-mr-1 rounded-lg p-1.5 text-muted transition-colors hover:bg-raised hover:text-ink lg:hidden"
          >
            <CloseIcon className="size-5" />
          </button>
        )}
      </div>

      <div className="px-4">
        {loading ? (
          <ValueCardSkeleton />
        ) : hasPortfolio ? (
          <ValueCard portfolio={portfolio} buckets={buckets} />
        ) : (
          <EmptyCard onDemo={loadDemo} seeding={seeding} />
        )}
      </div>

      {hasPortfolio && (
        <>
          <div className="flex items-baseline justify-between px-5 pt-6 pb-2">
            <h2 className="eyebrow">Holdings</h2>
            <span className="text-[0.6875rem] text-faint tnum">
              {portfolio.holdings.length}
            </span>
          </div>
          <div className="relative min-h-0 flex-1">
            <ul className="h-full space-y-px overflow-y-auto px-2 pb-4">
              {portfolio.holdings.map((h) => (
                <HoldingRow
                  key={h.schemeCode}
                  name={h.name}
                  amc={h.amc}
                  category={h.category}
                  value={h.currentValue}
                  share={
                    portfolio.totalValue > 0
                      ? h.currentValue / portfolio.totalValue
                      : 0
                  }
                />
              ))}
            </ul>
            {/* Fades the last row so a clipped list reads as scrollable. */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-surface to-transparent" />
          </div>
        </>
      )}

      {!hasPortfolio && <div className="flex-1" />}

      <div className="space-y-2 border-t border-line p-4">
        <button
          onClick={onUploadClick}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-line-strong bg-raised px-3 py-2.5 text-sm font-medium transition-colors hover:border-accent/60 hover:bg-overlay"
        >
          <UploadIcon className="size-4" />
          Upload CAS
        </button>
        {hasPortfolio && portfolio.isDemo && (
          <button
            onClick={removeDemo}
            disabled={removing}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-50"
          >
            {removing ? (
              <SpinnerIcon className="size-3.5 animate-spin" />
            ) : (
              <CloseIcon className="size-3.5" />
            )}
            Remove demo portfolio
          </button>
        )}
        {hasPortfolio && !portfolio.isDemo && (
          <button
            onClick={loadDemo}
            disabled={seeding}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted transition-colors hover:bg-raised hover:text-ink disabled:opacity-50"
          >
            {seeding ? (
              <SpinnerIcon className="size-3.5 animate-spin" />
            ) : (
              <SparkIcon className="size-3.5" />
            )}
            Load demo portfolio
          </button>
        )}
        <p className="px-1 pt-1 text-[0.625rem] leading-relaxed text-faint">
          Analysis only — never investment advice.
        </p>
      </div>
    </div>
  );
}

function ValueCard({
  portfolio,
  buckets,
}: {
  portfolio: PortfolioState;
  buckets: ReturnType<typeof allocation>;
}) {
  const asOf = formatAsOf(portfolio.asOf);
  return (
    <div className="rounded-card border border-line bg-raised p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">Portfolio value</p>
        {/* Demo and real positions look identical once loaded; without this the
            seeded portfolio reads as the user's own. */}
        {portfolio.isDemo && (
          <span className="shrink-0 rounded-full border border-warn/30 bg-warn/10 px-2 py-0.5 text-[0.625rem] font-medium text-warn">
            Demo data
          </span>
        )}
      </div>
      <p
        className="mt-1.5 text-[1.75rem] leading-none font-semibold tracking-tight tnum"
        title={formatINR(portfolio.totalValue)}
      >
        {formatINRCompact(portfolio.totalValue)}
      </p>
      <p className="mt-2 text-xs text-faint">
        {portfolio.holdings.length} fund
        {portfolio.holdings.length === 1 ? '' : 's'}
        {asOf && <> · as of {asOf}</>}
      </p>

      {buckets.length > 0 && (
        <>
          <div className="mt-3.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full">
            {buckets.map((b) => (
              <div
                key={b.category}
                style={{
                  width: `${Math.max(b.share * 100, 2)}%`,
                  backgroundColor: categoryColor(b.category),
                }}
              />
            ))}
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1">
            {buckets.map((b) => (
              <li
                key={b.category}
                className="flex items-center gap-1.5 text-[0.6875rem] text-muted"
              >
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: categoryColor(b.category) }}
                />
                <span className="capitalize">{b.category}</span>
                <span className="text-faint tnum">
                  {Math.round(b.share * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function ValueCardSkeleton() {
  return (
    <div className="rounded-card border border-line bg-raised p-4">
      <div className="skeleton h-2.5 w-24 rounded" />
      <div className="skeleton mt-3 h-7 w-32 rounded" />
      <div className="skeleton mt-3 h-2.5 w-40 rounded" />
      <div className="skeleton mt-4 h-1.5 w-full rounded-full" />
    </div>
  );
}

function EmptyCard({
  onDemo,
  seeding,
}: {
  onDemo: () => void;
  seeding: boolean;
}) {
  return (
    <div className="rounded-card border border-dashed border-line-strong bg-raised/50 p-4 text-center">
      <p className="text-sm font-medium">No portfolio yet</p>
      <p className="mt-1 text-xs leading-relaxed text-faint">
        Upload a CAMS or KFintech statement, or explore with sample data.
      </p>
      <button
        onClick={onDemo}
        disabled={seeding}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover disabled:opacity-60"
      >
        {seeding ? (
          <SpinnerIcon className="size-4 animate-spin" />
        ) : (
          <SparkIcon className="size-4" />
        )}
        {seeding ? 'Loading…' : 'Try the demo portfolio'}
      </button>
    </div>
  );
}

function HoldingRow({
  name,
  amc,
  category,
  value,
  share,
}: {
  name: string;
  amc: string;
  category: string | null;
  value: number;
  share: number;
}) {
  return (
    <li className="group relative rounded-lg px-3 py-2 transition-colors hover:bg-raised">
      <div className="flex items-baseline justify-between gap-3">
        <p className="truncate text-[0.8125rem] leading-snug font-medium" title={name}>
          {name}
        </p>
        <span
          className="shrink-0 text-[0.8125rem] text-muted tnum"
          title={formatINR(value)}
        >
          {formatINRCompact(value)}
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <span
          className="size-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: categoryColor(category ?? 'other') }}
        />
        <p className="truncate text-[0.6875rem] text-faint">{amc}</p>
        <span className="ml-auto shrink-0 text-[0.6875rem] text-faint tnum">
          {(share * 100).toFixed(1)}%
        </span>
      </div>
    </li>
  );
}
