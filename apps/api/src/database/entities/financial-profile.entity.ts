import { Column, Entity, PrimaryColumn } from 'typeorm';

export type RiskTolerance = 'conservative' | 'moderate' | 'aggressive';
export type TaxRegime = 'old' | 'new';

/**
 * What the user has told us about their circumstances. Every field is nullable:
 * this is built up over a conversation, and the planner has to say what it does
 * not know rather than assume a default for it.
 */
@Entity('financial_profiles')
export class FinancialProfile {
  @PrimaryColumn({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'int', name: 'birth_year', nullable: true })
  birthYear!: number | null;

  @Column({ type: 'int', name: 'retirement_age', nullable: true })
  retirementAge!: number | null;

  @Column({ type: 'numeric', precision: 18, scale: 2, name: 'monthly_income', nullable: true })
  monthlyIncome!: string | null;

  @Column({ type: 'numeric', precision: 18, scale: 2, name: 'monthly_expenses', nullable: true })
  monthlyExpenses!: string | null;

  @Column({ type: 'numeric', precision: 18, scale: 2, name: 'monthly_investable', nullable: true })
  monthlyInvestable!: string | null;

  @Column({ type: 'int', nullable: true })
  dependents!: number | null;

  @Column({ type: 'numeric', precision: 6, scale: 2, name: 'emergency_fund_months', nullable: true })
  emergencyFundMonths!: string | null;

  @Column({ type: 'text', name: 'risk_tolerance', nullable: true })
  riskTolerance!: RiskTolerance | null;

  @Column({ type: 'text', name: 'tax_regime', nullable: true })
  taxRegime!: TaxRegime | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ type: 'timestamptz', name: 'updated_at', default: () => 'now()' })
  updatedAt!: Date;
}
