import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** One persisted tool invocation — any answer can be reconstructed (§16.4). */
@Entity('tool_calls')
export class ToolCallRow {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'message_id' })
  messageId!: string;

  @Column({ type: 'int' })
  seq!: number;

  @Column({ type: 'text', name: 'tool_name' })
  toolName!: string;

  /** Value fields are masked by the log interceptor; raw args retained here. */
  @Column({ type: 'jsonb' })
  args!: unknown;

  @Column({ type: 'int', name: 'result_bytes', nullable: true })
  resultBytes!: number | null;

  @Column({ type: 'int', name: 'latency_ms' })
  latencyMs!: number;

  @Column({ type: 'boolean' })
  ok!: boolean;

  @Column({ type: 'text', name: 'error_code', nullable: true })
  errorCode!: string | null;
}
