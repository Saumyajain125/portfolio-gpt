import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type GoalKind =
  | 'retirement'
  | 'education'
  | 'home'
  | 'vehicle'
  | 'travel'
  | 'emergency'
  | 'other';

/** Something the user is saving towards, and what it will cost when they need it. */
@Entity('goals')
export class Goal {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'text' })
  name!: string;

  @Column({ type: 'text' })
  kind!: GoalKind;

  /** Rupees needed at target_date, if the user stated it that way. */
  @Column({ type: 'numeric', precision: 18, scale: 2, name: 'target_amount', nullable: true })
  targetAmount!: string | null;

  /**
   * What the goal costs in today's money. Inflated to target_date by the
   * planner — "college costs 20 lakh today" and "I need 20 lakh in 2040" are
   * different statements, and treating them alike understates the goal.
   */
  @Column({ type: 'numeric', precision: 18, scale: 2, name: 'present_cost', nullable: true })
  presentCost!: string | null;

  @Column({ type: 'date', name: 'target_date', nullable: true })
  targetDate!: string | null;

  /** 1 = highest. Used to order which shortfall to close first. */
  @Column({ type: 'int', default: 2 })
  priority!: number;

  @Column({ type: 'numeric', precision: 18, scale: 2, name: 'monthly_contribution', nullable: true })
  monthlyContribution!: string | null;

  @Column({ type: 'text', nullable: true })
  notes!: string | null;

  @Column({ type: 'timestamptz', name: 'created_at', default: () => 'now()' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'updated_at', default: () => 'now()' })
  updatedAt!: Date;
}
