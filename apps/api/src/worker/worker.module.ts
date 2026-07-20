import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { loggerModule, typeOrmModule } from '../config/infra';
import { ParseWorkerModule } from '../ingestion/parse-worker.module';
import { QueueModule } from '../queue/queue.module';

/** Standalone worker context — no HTTP, just the parse consumer (AD-5). */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    loggerModule(),
    typeOrmModule(),
    QueueModule,
    ParseWorkerModule,
  ],
})
export class WorkerModule {}
