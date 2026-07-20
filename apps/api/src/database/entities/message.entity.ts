import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Provider-format messages (JSONB) so a conversation replays exactly (§14.1). */
@Entity('messages')
export class Message {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'conversation_id' })
  conversationId!: string;

  @Column({ type: 'text' })
  role!: 'user' | 'assistant';

  @Column({ type: 'jsonb' })
  content!: unknown;

  @Column({ type: 'int', name: 'input_tokens', nullable: true })
  inputTokens!: number | null;

  @Column({ type: 'int', name: 'output_tokens', nullable: true })
  outputTokens!: number | null;

  @Column({ type: 'int', name: 'latency_ms', nullable: true })
  latencyMs!: number | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
