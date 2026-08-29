import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  getFinancialProfileInput,
  type GetFinancialProfileInput,
  type GetFinancialProfileResult,
} from 'shared';
import { num, round2 } from '../math/money';
import { readProfile, missingFields } from '../../planning/profile.repository';
import type { ToolContext, ToolDefinition } from '../tool.types';

/**
 * TOOL-9 — what the user has told us about themselves and what they are saving
 * for.
 *
 * The portfolio tools describe what is held; none of them says what it is for,
 * so "am I on track" had nothing to be on track against. This is the entry point
 * for any planning question, and it returns `missing` — the fields the planner
 * needs that the user has not stated — so the model asks for those instead of
 * assuming a value for them.
 */
@Injectable()
export class GetFinancialProfileTool
  implements ToolDefinition<GetFinancialProfileInput, GetFinancialProfileResult>
{
  readonly name = 'get_financial_profile' as const;
  readonly sideEffect = 'none' as const;
  readonly schema = getFinancialProfileInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    _args: GetFinancialProfileInput,
    ctx: ToolContext,
  ): Promise<GetFinancialProfileResult> => {
    const { profile, goals } = await readProfile(this.db, ctx.userId);

    const [row]: { total: string | null; as_of: string | null }[] =
      await this.db.query(
        `SELECT SUM(current_value) AS total, MAX(as_of) AS as_of
           FROM holdings
          WHERE user_id = $1
            AND as_of = (SELECT MAX(as_of) FROM holdings WHERE user_id = $1)`,
        [ctx.userId],
      );

    return {
      profile,
      goals,
      missing: missingFields(profile, goals),
      portfolio_value: round2(num(row?.total)),
      as_of: row?.as_of ?? null,
    };
  };
}
