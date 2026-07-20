import { z } from 'zod';

/**
 * Tool input schemas (TOOL-1…TOOL-6, docs/AGENT-TOOLS.md). Defined once here as
 * Zod: the handlers validate against them (Guard 1) and the provider gets the
 * JSON Schema via `toolJsonSchema`. Output types are declared alongside so the
 * web client and handlers share one contract.
 *
 * Every returned number is pre-computed and pre-rounded in TypeScript — the
 * model never does arithmetic (AD-3).
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'expected yyyy-mm-dd');

export const TXN_TYPES = [
  'PURCHASE',
  'PURCHASE_SIP',
  'REDEMPTION',
  'SWITCH_IN',
  'SWITCH_OUT',
  'DIVIDEND_PAYOUT',
  'DIVIDEND_REINVEST',
  'STT_TAX',
  'STAMP_DUTY',
] as const;

// ── TOOL-1 get_holdings ────────────────────────────────────────────────────
export const getHoldingsInput = z.object({
  category: z.string().optional(),
  amc: z.string().optional(),
  as_of: isoDate.optional(),
});
export type GetHoldingsInput = z.infer<typeof getHoldingsInput>;

export interface HoldingRow {
  scheme_code: string;
  name: string;
  amc: string;
  category: string;
  folio_no: string;
  units: number;
  nav: number;
  current_value: number;
}
export interface GetHoldingsResult {
  as_of: string | null;
  holdings: HoldingRow[];
  total_value: number;
}

// ── TOOL-2 get_transactions ────────────────────────────────────────────────
export const getTransactionsInput = z.object({
  scheme_code: z.string().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  txn_type: z.enum(TXN_TYPES).optional(),
});
export type GetTransactionsInput = z.infer<typeof getTransactionsInput>;

export interface TransactionRow {
  txn_date: string;
  scheme_code: string;
  txn_type: string;
  amount: number;
  units: number | null;
  nav: number | null;
}
export interface GetTransactionsResult {
  rows: TransactionRow[];
  total_count: number;
  truncated: boolean;
  sum_invested: number;
  sum_redeemed: number;
}

// ── TOOL-3 calculate_xirr ──────────────────────────────────────────────────
export const calculateXirrInput = z.object({
  scope: z.enum(['portfolio', 'category', 'scheme']),
  scheme_code: z.string().optional(),
  category: z.string().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export type CalculateXirrInput = z.infer<typeof calculateXirrInput>;

export interface CalculateXirrResult {
  xirr_pct: number | null;
  cashflow_count: number;
  from: string | null;
  to: string | null;
  note?: string;
}

// ── TOOL-4 get_asset_allocation ────────────────────────────────────────────
export const getAssetAllocationInput = z.object({
  group_by: z.enum(['category', 'amc', 'market_cap']),
  as_of: isoDate.optional(),
});
export type GetAssetAllocationInput = z.infer<typeof getAssetAllocationInput>;

export interface AllocationBucket {
  label: string;
  value: number;
  pct: number;
}
export interface GetAssetAllocationResult {
  as_of: string | null;
  total_value: number;
  buckets: AllocationBucket[];
}

// ── TOOL-5 compare_funds ───────────────────────────────────────────────────
export const compareFundsInput = z.object({
  scheme_code_a: z.string(),
  scheme_code_b: z.string(),
});
export type CompareFundsInput = z.infer<typeof compareFundsInput>;

export interface FundComparison {
  scheme_code: string;
  name: string;
  amc: string;
  category: string;
  sub_category: string | null;
  market_cap: string | null;
  units: number;
  current_value: number;
  invested: number;
  xirr_pct: number | null;
}
export interface CompareFundsResult {
  a: FundComparison | null;
  b: FundComparison | null;
}

// ── TOOL-6 search_documents ────────────────────────────────────────────────
export const searchDocumentsInput = z.object({
  query: z.string().min(1),
  scheme_code: z.string().optional(),
  top_k: z.number().int().min(1).max(10).optional(),
});
export type SearchDocumentsInput = z.infer<typeof searchDocumentsInput>;

export interface DocumentChunk {
  chunk_id: string;
  doc_id: string;
  page_no: number | null;
  scheme_code: string | null;
  section_title: string | null;
  content: string;
  score: number;
}
export type SearchDocumentsResult = DocumentChunk[];

// ── Registry metadata ──────────────────────────────────────────────────────
export type ToolName =
  | 'get_holdings'
  | 'get_transactions'
  | 'calculate_xirr'
  | 'get_asset_allocation'
  | 'compare_funds'
  | 'search_documents';

/**
 * Descriptions are prompt engineering (§12.4): say WHEN to use it, state numbers
 * are final, and name the neighbouring tool so the model routes rather than guesses.
 */
export const TOOL_SCHEMAS: Record<ToolName, { schema: z.ZodType; description: string }> = {
  get_holdings: {
    schema: getHoldingsInput,
    description:
      'Current portfolio positions and their statement-date values. Use for ' +
      '"what do I hold", total value, or per-fund holdings. Returns values ' +
      'already computed and rounded — do not recompute. For transaction history ' +
      'use get_transactions; for returns use calculate_xirr; for exposure ' +
      'breakdowns use get_asset_allocation.',
  },
  get_transactions: {
    schema: getTransactionsInput,
    description:
      'The transaction ledger (purchases, SIPs, redemptions, switches). Use for ' +
      'listing transactions or totals invested/redeemed. Paginated to 200 rows ' +
      'with a summary. Amounts are final. For current value use get_holdings; for ' +
      'annualised return use calculate_xirr.',
  },
  calculate_xirr: {
    schema: calculateXirrInput,
    description:
      'Annualised return (XIRR) over the cashflow series, computed in TypeScript. ' +
      'Use for "my return", "how have I done" at portfolio, category, or scheme ' +
      'scope. The returned percentage is final — never recompute it. For raw ' +
      'cashflows use get_transactions.',
  },
  get_asset_allocation: {
    schema: getAssetAllocationInput,
    description:
      'Break the portfolio into buckets by fund category, AMC, or market-cap tier. ' +
      'Use for exposure, concentration, and diversification questions. Values and ' +
      'percentages are computed and rounded server-side — do not recompute. For ' +
      'individual positions use get_holdings.',
  },
  compare_funds: {
    schema: compareFundsInput,
    description:
      'Side-by-side metrics for two schemes the user holds (units, value, ' +
      'invested, XIRR each). Use for "compare A and B". Numbers are final. For ' +
      'prose facts like mandate or benchmark, also call search_documents.',
  },
  search_documents: {
    schema: searchDocumentsInput,
    description:
      'Hybrid search over scheme documents (SIDs, factsheets) for facts like ' +
      'expense ratio, benchmark, or mandate. Use when the answer is textual, not ' +
      'numeric portfolio data. Returns chunks with document id and page for ' +
      'citation. For the user\'s own positions use get_holdings.',
  },
};

/** JSON Schema for a tool input, for the provider's tool definition. */
export function toolJsonSchema(name: ToolName): Record<string, unknown> {
  return z.toJSONSchema(TOOL_SCHEMAS[name].schema, {
    target: 'draft-2020-12',
  }) as Record<string, unknown>;
}
