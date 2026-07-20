import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Document } from '../database/entities';
import { ParserModule } from '../parser/parser.module';
import { StorageModule } from '../storage/storage.module';
import { CasParseProcessor } from './cas-parse.processor';
import { PortfolioWriter } from './portfolio-writer.service';

/**
 * The CAS parse consumer. Imported inline by AppModule for single-process dev
 * (RUN_WORKER_INLINE !== 'false'), or hosted alone by worker.ts in production
 * so a slow parse never shares the API's event loop (AD-5, ARCHITECTURE.md).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([Document]),
    StorageModule,
    ParserModule,
  ],
  providers: [CasParseProcessor, PortfolioWriter],
})
export class ParseWorkerModule {}
