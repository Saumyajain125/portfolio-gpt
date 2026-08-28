import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AgentModule } from '../agent/agent.module';
import { ChatModule } from '../chat/chat.module';
import { loggerModule, typeOrmModule } from '../config/infra';
import { SessionOrIpThrottlerGuard } from '../config/throttler.guard';
import { CryptoModule } from '../crypto/crypto.module';
import { DemoModule } from '../demo/demo.module';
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
    ScheduleModule.forRoot(),
    // Global default: 120 requests / minute per session-or-IP (Q-5). Routes
    // tighten this with @Throttle (chat, upload).
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    QueueModule,
    CryptoModule,
    IngestionModule,
    AgentModule,
    ChatModule,
    DemoModule,
    HealthModule,
    ...inlineWorker,
  ],
  providers: [{ provide: APP_GUARD, useClass: SessionOrIpThrottlerGuard }],
})
export class AppModule {}
