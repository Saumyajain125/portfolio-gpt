import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  compareFundsInput,
  type CompareFundsInput,
  type CompareFundsResult,
  type FundComparison,
} from 'shared';
import { num, round2 } from '../math/money';
import { xirr, type Cashflow } from '../math/xirr';
import type { ToolContext, ToolDefinition } from '../tool.types';

/**
 * TOOL-5 — side-by-side of two schemes the user holds (units, value, invested,
 * XIRR each). Prose facts (mandate, benchmark) come from search_documents.
 */
@Injectable()
export class CompareFundsTool
  implements ToolDefinition<CompareFundsInput, CompareFundsResult>
{
  readonly name = 'compare_funds' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = compareFundsInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    args: CompareFundsInput,
    ctx: ToolContext,
  ): Promise<CompareFundsResult> => {
    const [a, b] = await Promise.all([
      this.buildOne(args.scheme_code_a, ctx.userId),
      this.buildOne(args.scheme_code_b, ctx.userId),
    ]);
    return { a, b };
  };

  private async buildOne(
    schemeCode: string,
    userId: string,
  ): Promise<FundComparison | null> {
    const scheme: {
      scheme_code: string;
      name: string;
      amc: string;
      category: string;
      sub_category: string | null;
      market_cap: string | null;
    } | undefined = (
      await this.db.query(
        `SELECT scheme_code, name, amc, category, sub_category, market_cap
           FROM schemes WHERE scheme_code = $1`,
        [schemeCode],
      )
    )[0];
    if (!scheme) return null;

    const holding: { value: string | null; units: string | null; as_of: string | null } = (
      await this.db.query(
        `SELECT SUM(current_value) AS value, SUM(units) AS units, MAX(as_of) AS as_of
           FROM holdings
          WHERE user_id = $1 AND scheme_code = $2
            AND as_of = (SELECT MAX(as_of) FROM holdings WHERE user_id = $1)`,
        [userId, schemeCode],
      )
    )[0] ?? { value: null, units: null, as_of: null };

    const txns: { txn_date: string; amount: string }[] = await this.db.query(
      `SELECT txn_date, amount FROM transactions
        WHERE user_id = $1 AND scheme_code = $2 AND amount <> 0
        ORDER BY txn_date ASC`,
      [userId, schemeCode],
    );

    const flows: Cashflow[] = txns.map((t) => ({ date: t.txn_date, amount: num(t.amount) }));
    const invested = txns
      .filter((t) => num(t.amount) < 0)
      .reduce((s, t) => s + -num(t.amount), 0);
    if (holding.as_of && num(holding.value) > 0) {
      flows.push({ date: holding.as_of, amount: num(holding.value) });
    }

    return {
      scheme_code: scheme.scheme_code,
      name: scheme.name,
      amc: scheme.amc,
      category: scheme.category,
      sub_category: scheme.sub_category,
      market_cap: scheme.market_cap,
      units: round2(num(holding.units)),
      current_value: round2(num(holding.value)),
      invested: round2(invested),
      xirr_pct: xirr(flows),
    };
  }
}
