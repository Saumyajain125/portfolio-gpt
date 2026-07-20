import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  calculateXirrInput,
  type CalculateXirrInput,
  type CalculateXirrResult,
} from 'shared';
import { num } from '../math/money';
import { xirr, type Cashflow } from '../math/xirr';
import type { ToolContext, ToolDefinition } from '../tool.types';

/**
 * TOOL-3 — annualised return. Cashflows come from the ledger (amounts are stored
 * signed for XIRR: investments negative, redemptions positive) plus a terminal
 * inflow equal to the current holding value at the latest as_of. Solved in TS.
 */
@Injectable()
export class CalculateXirrTool
  implements ToolDefinition<CalculateXirrInput, CalculateXirrResult>
{
  readonly name = 'calculate_xirr' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = calculateXirrInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    args: CalculateXirrInput,
    ctx: ToolContext,
  ): Promise<CalculateXirrResult> => {
    const codes = await this.scopeCodes(args, ctx.userId);
    if (codes === null) {
      return {
        xirr_pct: null,
        cashflow_count: 0,
        from: null,
        to: null,
        note: 'Scope requires a scheme_code (scheme) or category (category).',
      };
    }

    // Ledger cashflows (already signed; zero-amount tax/reinvest rows excluded).
    const txnRows: { txn_date: string; amount: string }[] = await this.db.query(
      `SELECT txn_date, amount FROM transactions
        WHERE user_id = $1 AND amount <> 0 AND scheme_code = ANY($2::text[])
          AND ($3::date IS NULL OR txn_date >= $3)
          AND ($4::date IS NULL OR txn_date <= $4)
        ORDER BY txn_date ASC`,
      [ctx.userId, codes, args.from ?? null, args.to ?? null],
    );
    const flows: Cashflow[] = txnRows.map((r) => ({
      date: r.txn_date,
      amount: num(r.amount),
    }));

    // Terminal inflow: current value of in-scope holdings at the latest as_of.
    const terminal: { as_of: string | null; value: string | null } = (
      await this.db.query(
        `SELECT MAX(as_of) AS as_of, SUM(current_value) AS value
           FROM holdings
          WHERE user_id = $1 AND scheme_code = ANY($2::text[])
            AND as_of = (SELECT MAX(as_of) FROM holdings WHERE user_id = $1)`,
        [ctx.userId, codes],
      )
    )[0] ?? { as_of: null, value: null };

    if (terminal.as_of && num(terminal.value) > 0) {
      flows.push({ date: terminal.as_of, amount: num(terminal.value) });
    }

    const result = xirr(flows);
    return {
      xirr_pct: result,
      cashflow_count: flows.length,
      from: flows.length ? flows[0].date : null,
      to: terminal.as_of,
      note:
        result === null && flows.length > 0
          ? 'Not enough cashflow variation to compute a return.'
          : undefined,
    };
  };

  /**
   * Resolve the in-scope scheme codes. Returns null for an invalid scope (missing
   * required arg). userId is always bound from the session, never from args (FR-13).
   */
  private async scopeCodes(
    args: CalculateXirrInput,
    userId: string,
  ): Promise<string[] | null> {
    if (args.scope === 'scheme') {
      return args.scheme_code ? [args.scheme_code] : null;
    }
    if (args.scope === 'category') {
      if (!args.category) return null;
      const rows: { scheme_code: string }[] = await this.db.query(
        'SELECT scheme_code FROM schemes WHERE category = $1',
        [args.category],
      );
      return rows.map((r) => r.scheme_code);
    }
    // portfolio: every scheme the user has transacted in.
    const rows: { scheme_code: string }[] = await this.db.query(
      'SELECT DISTINCT scheme_code FROM transactions WHERE user_id = $1',
      [userId],
    );
    return rows.map((r) => r.scheme_code);
  }
}
