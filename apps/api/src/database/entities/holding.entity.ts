import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('holdings')
export class Holding {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'folio_id' })
  folioId!: string;

  @Column({ type: 'text', name: 'scheme_code' })
  schemeCode!: string;

  @Column({ type: 'numeric', precision: 18, scale: 4 })
  units!: string;

  @Column({ type: 'numeric', precision: 12, scale: 4 })
  nav!: string;

  /** Generated column (units * nav) — read-only. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'current_value',
    insert: false,
    update: false,
  })
  currentValue!: string;

  @Column({ type: 'date', name: 'as_of' })
  asOf!: string;
}
