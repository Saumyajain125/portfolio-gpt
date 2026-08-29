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

// ── TOOL-7 query_portfolio ─────────────────────────────────────────────────
/**
 * The composable slice tool. The model picks the dimensions, measures, filters
 * and ordering it wants; every value is still aggregated and rounded in
 * TypeScript (AD-3). Both lists are closed enums — they map to a whitelisted SQL
 * expression, so the model can compose a query without composing SQL.
 */
export const QUERY_DIMENSIONS = [
  'scheme',
  'category',
  'sub_category',
  'amc',
  'market_cap',
  'folio',
] as const;
export type QueryDimension = (typeof QUERY_DIMENSIONS)[number];

export const QUERY_MEASURES = [
  'current_value',
  'invested',
  'gain',
  'gain_pct',
  'pct_of_portfolio',
  'units',
  'xirr_pct',
] as const;
export type QueryMeasure = (typeof QUERY_MEASURES)[number];

export const queryPortfolioInput = z.object({
  group_by: z.array(z.enum(QUERY_DIMENSIONS)).min(1).max(2),
  measures: z.array(z.enum(QUERY_MEASURES)).min(1),
  filters: z
    .object({
      category: z.string().optional(),
      sub_category: z.string().optional(),
      amc: z.string().optional(),
      market_cap: z.string().optional(),
      scheme_code: z.string().optional(),
      folio_no: z.string().optional(),
    })
    .optional(),
  sort_by: z.enum(QUERY_MEASURES).optional(),
  sort_dir: z.enum(['asc', 'desc']).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  as_of: isoDate.optional(),
});
export type QueryPortfolioInput = z.infer<typeof queryPortfolioInput>;

export interface QueryPortfolioRow {
  /** Human-readable name for the group (scheme name, category, AMC, folio no). */
  label: string;
  /** The dimension values that define this row, keyed by dimension name. */
  group: Partial<Record<QueryDimension, string>>;
  current_value?: number;
  invested?: number;
  gain?: number;
  gain_pct?: number | null;
  pct_of_portfolio?: number;
  units?: number;
  xirr_pct?: number | null;
}
export interface QueryPortfolioResult {
  as_of: string | null;
  group_by: QueryDimension[];
  measures: QueryMeasure[];
  rows: QueryPortfolioRow[];
  /** Totals across every matching row, computed before `limit` is applied. */
  totals: {
    current_value: number;
    invested: number;
    gain: number;
    gain_pct: number | null;
  };
  /** Whole-portfolio value at as_of — the denominator behind pct_of_portfolio. */
  portfolio_total_value: number;
  row_count: number;
  truncated: boolean;
  note?: string;
}

// ── TOOL-8 project_scenario ────────────────────────────────────────────────
export const projectScenarioInput = z.object({
  basis: z.enum(['portfolio', 'category', 'scheme']),
  category: z.string().optional(),
  scheme_code: z.string().optional(),
  years: z.number().int().min(1).max(40),
  /** Omit to use the basis's own historical XIRR as the assumed rate. */
  annual_return_pct: z.number().min(-50).max(60).optional(),
  monthly_contribution: z.number().min(0).max(10_000_000).optional(),
  /** Extra what-if rates alongside the base assumption (default ±5pp). */
  scenario_return_pcts: z.array(z.number().min(-50).max(60)).max(3).optional(),
  as_of: isoDate.optional(),
});
export type ProjectScenarioInput = z.infer<typeof projectScenarioInput>;

export interface ProjectionYear {
  year: number;
  /** Cumulative contributions added by the end of this year. */
  contributed: number;
  projected_value: number;
}
export interface ProjectionScenario {
  label: string;
  annual_return_pct: number;
  final_value: number;
  /** final_value − starting_value − total_contributed. */
  total_growth: number;
  schedule: ProjectionYear[];
}
export interface ProjectScenarioResult {
  basis: ProjectScenarioInput['basis'];
  label: string;
  as_of: string | null;
  starting_value: number;
  assumption: {
    /** null when no rate was supplied and no history exists to derive one. */
    annual_return_pct: number | null;
    source: 'user_supplied' | 'historical_xirr' | 'unavailable';
    historical_xirr_pct: number | null;
    monthly_contribution: number;
    years: number;
  };
  total_contributed: number;
  /** Base assumption first, then the what-if rates. Empty when no rate resolved. */
  scenarios: ProjectionScenario[];
  disclaimer: string;
  note?: string;
}

// ── Registry metadata ──────────────────────────────────────────────────────
export type ToolName =
  | 'get_holdings'
  | 'get_transactions'
  | 'calculate_xirr'
  | 'get_asset_allocation'
  | 'compare_funds'
  | 'search_documents'
  | 'query_portfolio'
  | 'project_scenario';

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
  query_portfolio: {
    schema: queryPortfolioInput,
    description:
      'Flexible slice of the portfolio: you choose the grouping (scheme, category, ' +
      'sub_category, amc, market_cap, folio), the measures (current_value, invested, ' +
      'gain, gain_pct, pct_of_portfolio, units, xirr_pct), filters, sort and limit. ' +
      'Use this whenever the fixed tools do not have the exact cut you need — ' +
      'best/worst performers, top-N by value, gain per fund, concentration by ' +
      'sub-category. Prefer one query_portfolio call over stitching several ' +
      'get_holdings/calculate_xirr calls together. Every number is aggregated and ' +
      'rounded server-side and is final — never recompute, re-total, or re-rank ' +
      'them yourself; ask for the sort you want instead. Covers current positions ' +
      'only, so fully exited funds do not appear — use get_transactions for those. ' +
      '"invested" is total purchases and does not subtract redemptions, so for a ' +
      'partly redeemed fund "gain" understates the real return — use xirr_pct ' +
      'there, and say which measure you used.',
  },
  project_scenario: {
    schema: projectScenarioInput,
    description:
      'Compound a current position forward under an explicit, stated return ' +
      'assumption. Use for "what if", "how much will I have", retirement or goal ' +
      'questions. This is arithmetic on an assumption you supply, NOT a forecast: ' +
      'if you omit annual_return_pct it uses the holding\'s own historical XIRR, ' +
      'and if neither exists it returns no scenarios and you must ask the user for ' +
      'a rate rather than inventing one. Always state the assumed rate and that it ' +
      'is an assumption when reporting the result. Returns a year-by-year schedule ' +
      'plus what-if bands, all computed in TypeScript — do not extend, interpolate, ' +
      'or compound the numbers further yourself.',
  },
};

/** JSON Schema for a tool input, for the provider's tool definition. */
export function toolJsonSchema(name: ToolName): Record<string, unknown> {
  return z.toJSONSchema(TOOL_SCHEMAS[name].schema, {
    target: 'draft-2020-12',
  }) as Record<string, unknown>;
}
