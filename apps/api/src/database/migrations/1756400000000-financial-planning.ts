import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Financial planning: what the portfolio is *for*.
 *
 * Everything before this describes what the user holds. None of it says what
 * they are saving towards, when they need the money, or what they can add each
 * month — so any question of the form "am I on track" had nothing to be on track
 * against, and the agent could only ever describe the present.
 *
 * Money stays numeric (CLAUDE.md rule 6). Both tables are user-owned and carry
 * user_id for the FR-13 scoping predicate; goals cascade with the user.
 */
export class FinancialPlanning1756400000000 implements MigrationInterface {
  name = 'FinancialPlanning1756400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE financial_profiles (
        user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        birth_year            int,
        retirement_age        int,
        monthly_income        numeric(18,2),
        monthly_expenses      numeric(18,2),
        monthly_investable    numeric(18,2),
        dependents            int,
        emergency_fund_months numeric(6,2),
        risk_tolerance        text CHECK (risk_tolerance IN ('conservative','moderate','aggressive')),
        tax_regime            text CHECK (tax_regime IN ('old','new')),
        notes                 text,
        updated_at            timestamptz NOT NULL DEFAULT now()
      )`);

    await q.query(`
      CREATE TABLE goals (
        id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name                 text NOT NULL,
        kind                 text NOT NULL DEFAULT 'other'
                               CHECK (kind IN ('retirement','education','home','vehicle','travel','emergency','other')),
        target_amount        numeric(18,2),
        target_date          date,
        -- Present-day cost, inflated to target_date by the planner. A parent who
        -- says "college costs 20 lakh today" means something different from
        -- "I need 20 lakh in 2040", and conflating them understates the goal.
        present_cost         numeric(18,2),
        priority             int NOT NULL DEFAULT 2,
        monthly_contribution numeric(18,2),
        notes                text,
        created_at           timestamptz NOT NULL DEFAULT now(),
        updated_at           timestamptz NOT NULL DEFAULT now(),
        -- One goal per name per user, so a re-stated goal updates rather than
        -- accumulating duplicates each time it comes up in conversation.
        UNIQUE (user_id, name)
      )`);

    await q.query(`CREATE INDEX goals_user_id_idx ON goals(user_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS goals`);
    await q.query(`DROP TABLE IF EXISTS financial_profiles`);
  }
}
