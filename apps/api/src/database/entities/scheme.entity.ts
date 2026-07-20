import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Shared reference data — the join point between holdings and doc_chunks. */
@Entity('schemes')
export class Scheme {
  @PrimaryColumn({ type: 'text', name: 'scheme_code' })
  schemeCode!: string;

  @Column({ type: 'text' })
  name!: string;

  @Column({ type: 'text' })
  amc!: string;

  @Column({ type: 'text' })
  category!: string;

  @Column({ type: 'text', name: 'sub_category', nullable: true })
  subCategory!: string | null;

  @Column({ type: 'text', name: 'market_cap', nullable: true })
  marketCap!: string | null;

  @Column({ type: 'text', nullable: true })
  isin!: string | null;

  /** Naming variants for fuzzy matching statement scheme names (PRD §11.1). */
  @Column({ type: 'text', array: true, default: () => "'{}'" })
  aliases!: string[];
}
