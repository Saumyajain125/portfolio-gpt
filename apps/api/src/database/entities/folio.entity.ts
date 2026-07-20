import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('folios')
export class Folio {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId!: string;

  @Column({ type: 'uuid', name: 'document_id' })
  documentId!: string;

  @Column({ type: 'text', name: 'folio_no' })
  folioNo!: string;

  @Column({ type: 'text' })
  amc!: string;
}
