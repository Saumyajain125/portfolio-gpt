import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { DocumentStatus, ParseErrorCode } from 'shared';

export interface ParseWarning {
  code: ParseErrorCode;
  detail: string;
}

@Entity('documents')
export class Document {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'text', name: 's3_key' })
  s3Key!: string;

  @Column({ type: 'text', name: 'file_hash' })
  fileHash!: string;

  @Column({ type: 'text', nullable: true })
  registrar!: 'CAMS' | 'KFINTECH' | null;

  @Column({ type: 'text', default: 'QUEUED' })
  status!: DocumentStatus;

  @Column({ type: 'text', name: 'error_code', nullable: true })
  errorCode!: ParseErrorCode | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  warnings!: ParseWarning[];

  @Column({ type: 'date', name: 'statement_from', nullable: true })
  statementFrom!: string | null;

  @Column({ type: 'date', name: 'statement_to', nullable: true })
  statementTo!: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'parsed_at', nullable: true })
  parsedAt!: Date | null;
}
