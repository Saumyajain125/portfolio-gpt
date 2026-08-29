'use client';

import { useCallback, useEffect, useState } from 'react';

export interface Holding {
  schemeCode: string;
  name: string;
  amc: string;
  category: string | null;
  units: number;
  nav: number;
  currentValue: number;
}

export interface PortfolioState {
  asOf: string | null;
  totalValue: number;
  holdings: Holding[];
  /** Seeded demo positions rather than an uploaded statement. */
  isDemo: boolean;
}

const EMPTY: PortfolioState = {
  asOf: null,
  totalValue: 0,
  holdings: [],
  isDemo: false,
};

/**
 * Single source of truth for the loaded portfolio. Owned by the app shell and
 * passed down, so a CAS upload or a demo seed refreshes the sidebar immediately.
 */
export function usePortfolio() {
  const [data, setData] = useState<PortfolioState>(EMPTY);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/portfolio/holdings');
      if (res.ok) setData(await res.json());
    } catch {
      /* offline or API down — keep the last known state */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    portfolio: data,
    loading,
    refresh,
    isEmpty: data.holdings.length === 0,
  };
}

/** Buckets holdings by category, largest first, with each share of the total. */
export function allocation(p: PortfolioState) {
  const totals = new Map<string, number>();
  for (const h of p.holdings) {
    const key = h.category ?? 'other';
    totals.set(key, (totals.get(key) ?? 0) + h.currentValue);
  }
  return [...totals.entries()]
    .map(([category, value]) => ({
      category,
      value,
      share: p.totalValue > 0 ? value / p.totalValue : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

/** '2024-03-31' → '31 Mar 2024'. Dates arrive as plain ISO dates, never times. */
export function formatAsOf(iso: string | null): string | null {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  return `${d} ${months[m - 1]} ${y}`;
}

/** Bar/dot colour per category. Deliberately not the gain/loss greens and reds. */
export const CATEGORY_COLOR: Record<string, string> = {
  equity: 'var(--color-accent)',
  debt: 'oklch(0.72 0.10 300)',
  hybrid: 'oklch(0.78 0.10 95)',
  other: 'var(--color-faint)',
};

export function categoryColor(category: string): string {
  return CATEGORY_COLOR[category] ?? CATEGORY_COLOR.other;
}
