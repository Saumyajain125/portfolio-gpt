import './config/pg-date';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { WorkerModule } from './worker/worker.module';

/**
 * Production worker entrypoint. Runs the BullMQ parse consumer without an HTTP
 * server so a slow parse never shares the API's event loop. In dev the consumer
 * runs inline in the API (RUN_WORKER_INLINE); this is the separated deploy path.
 */
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  app.get(Logger).log('CAS parse worker started');
}

bootstrap();
