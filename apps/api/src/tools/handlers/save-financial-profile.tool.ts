import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  saveFinancialProfileInput,
  type SaveFinancialProfileInput,
  type SaveFinancialProfileResult,
} from 'shared';
import { missingFields, readProfile, today } from '../../planning/profile.repository';
import type { ToolContext, ToolDefinition } from '../tool.types';

/** Profile columns, in the order they are written. */
const COLUMNS: [keyof SaveFinancialProfileInput, string][] = [
  ['retirement_age', 'retirement_age'],
  ['monthly_income', 'monthly_income'],
  ['monthly_expenses', 'monthly_expenses'],
  ['monthly_investable', 'monthly_investable'],
  ['dependents', 'dependents'],
  ['emergency_fund_months', 'emergency_fund_months'],
  ['risk_tolerance', 'risk_tolerance'],
  ['tax_regime', 'tax_regime'],
  ['notes', 'notes'],
];

/**
 * TOOL-10 — persist what the user has just said about themselves.
 *
 * This is the one tool that writes, and it is deliberately the narrowest write
 * there is: it touches only the caller's own `financial_profiles` row and their
 * own `goals`, both bound to ctx.userId from the session (FR-13). It cannot
 * reach another user's data, cannot touch holdings or transactions, and cannot
 * delete anything but a goal the user named. The blast radius of a successful
 * prompt injection here is a wrong retirement age — visible in the plan panel
 * and correctable by saying so (GUARDRAILS.md L2, amended).
 *
 * Age is written as a birth year. An age stored verbatim is wrong within a year,
 * and every projection built on it silently drifts.
 */
@Injectable()
export class SaveFinancialProfileTool
  implements ToolDefinition<SaveFinancialProfileInput, SaveFinancialProfileResult>
{
  readonly name = 'save_financial_profile' as const;
  readonly sideEffect = 'write_own_profile' as const;
  readonly schema = saveFinancialProfileInput;

  constructor(@InjectDataSource() private readonly db: DataSource) {}

  handler = async (
    args: SaveFinancialProfileInput,
    ctx: ToolContext,
  ): Promise<SaveFinancialProfileResult> => {
    const saved: string[] = [];

    await this.db.transaction(async (tx) => {
      const cols: string[] = [];
      const values: unknown[] = [ctx.userId];

      if (args.current_age != null) {
        cols.push('birth_year');
        values.push(Number(today().slice(0, 4)) - args.current_age);
        saved.push('current_age');
      }
      for (const [key, column] of COLUMNS) {
        const value = args[key];
        if (value === undefined) continue;
        cols.push(column);
        values.push(value);
        saved.push(column);
      }

      if (cols.length) {
        const placeholders = cols.map((_, i) => `$${i + 2}`);
        const updates = cols.map((c, i) => `${c} = $${i + 2}`);
        await tx.query(
          `INSERT INTO financial_profiles (user_id, ${cols.join(', ')})
           VALUES ($1, ${placeholders.join(', ')})
           ON CONFLICT (user_id) DO UPDATE
             SET ${updates.join(', ')}, updated_at = now()`,
          values,
        );
      }

      if (args.goal) {
        const g = args.goal;
        // Keyed on (user_id, name): re-stating a goal refines it instead of
        // stacking a second copy every time it comes up in conversation.
        // COALESCE keeps fields the user did not restate.
        await tx.query(
          `INSERT INTO goals (user_id, name, kind, target_amount, present_cost,
                              target_date, priority, monthly_contribution)
           VALUES ($1,$2,COALESCE($3,'other'),$4,$5,$6,COALESCE($7,2),$8)
           ON CONFLICT (user_id, name) DO UPDATE SET
             kind                 = COALESCE(EXCLUDED.kind, goals.kind),
             target_amount        = COALESCE(EXCLUDED.target_amount, goals.target_amount),
             present_cost         = COALESCE(EXCLUDED.present_cost, goals.present_cost),
             target_date          = COALESCE(EXCLUDED.target_date, goals.target_date),
             priority             = COALESCE(EXCLUDED.priority, goals.priority),
             monthly_contribution = COALESCE(EXCLUDED.monthly_contribution, goals.monthly_contribution),
             updated_at           = now()`,
          [
            ctx.userId,
            g.name,
            g.kind ?? null,
            g.target_amount ?? null,
            g.present_cost ?? null,
            g.target_date ?? null,
            g.priority ?? null,
            g.monthly_contribution ?? null,
          ],
        );
        saved.push(`goal:${g.name}`);
      }

      if (args.remove_goal) {
        await tx.query(`DELETE FROM goals WHERE user_id = $1 AND name = $2`, [
          ctx.userId,
          args.remove_goal,
        ]);
        saved.push(`removed:${args.remove_goal}`);
      }
    });

    const { profile, goals } = await readProfile(this.db, ctx.userId);
    return { saved, goals, missing: missingFields(profile, goals) };
  };
}
