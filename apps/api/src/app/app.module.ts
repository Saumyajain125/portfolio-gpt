import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AgentModule } from '../agent/agent.module';
import { ChatModule } from '../chat/chat.module';
import { loggerModule, typeOrmModule } from '../config/infra';
import { CryptoModule } from '../crypto/crypto.module';
import { HealthModule } from '../health/health.module';
import { IngestionModule } from '../ingestion/ingestion.module';
import { ParseWorkerModule } from '../ingestion/parse-worker.module';
import { QueueModule } from '../queue/queue.module';

// Run the parse consumer in-process for dev; set RUN_WORKER_INLINE=false in
// production and run worker.ts separately (AD-5).
const inlineWorker =
  process.env.RUN_WORKER_INLINE !== 'false' ? [ParseWorkerModule] : [];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    loggerModule(),
    typeOrmModule(),
    QueueModule,
    CryptoModule,
    IngestionModule,
    AgentModule,
    ChatModule,
    HealthModule,
    ...inlineWorker,
  ],
})
export class AppModule {}
