import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { CAS_PARSE_QUEUE } from './queue.constants';

function redisConnection() {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 6379,
    password: url.password || undefined,
  };
}

/**
 * Shared queue wiring. Retry policy lives here: 3 attempts with exponential
 * backoff (FR-06). The processor decides per-error whether to exhaust retries
 * or fail fast (permanent errors are not retried — see cas-parse.processor).
 */
@Global()
@Module({
  imports: [
    BullModule.forRoot({ connection: redisConnection() }),
    BullModule.registerQueue({
      name: CAS_PARSE_QUEUE,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: true, // drop payload (incl. password) once done
        // Retained for diagnosis; the processor scrubs the password from the
        // payload before the job reaches this state.
        removeOnFail: { count: 50 },
      },
    }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
