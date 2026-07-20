import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type TxnType =
  | 'PURCHASE'
  | 'PURCHASE_SIP'
  | 'REDEMPTION'
  | 'SWITCH_IN'
  | 'SWITCH_OUT'
  | 'DIVIDEND_PAYOUT'
  | 'DIVIDEND_REINVEST'
  | 'STT_TAX'
  | 'STAMP_DUTY';

@Entity('transactions')
export class Transaction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'folio_id' })
  folioId!: string;

  @Column({ type: 'text', name: 'scheme_code' })
  schemeCode!: string;

  @Column({ type: 'date', name: 'txn_date' })
  txnDate!: string;

  @Column({ type: 'text', name: 'txn_type' })
  txnType!: TxnType;

  /** Signed for XIRR: outflows (purchases) negative, inflows positive. */
  @Column({ type: 'numeric', precision: 18, scale: 2 })
  amount!: string;

  @Column({ type: 'numeric', precision: 18, scale: 4, nullable: true })
  units!: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 4, nullable: true })
  nav!: string | null;

  /** Idempotency conflict target for re-upload (FR-07). */
  @Column({ type: 'text', name: 'external_ref' })
  externalRef!: string;
}
