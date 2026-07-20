import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Document, Folio, Holding, Transaction } from '../database/entities';
import { StorageModule } from '../storage/storage.module';
import { UsersModule } from '../users/users.module';
import { IngestionController } from './ingestion.controller';
import { IngestionService } from './ingestion.service';

/** HTTP-side ingestion: upload, status, delete. The parse worker is separate. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Document, Folio, Holding, Transaction]),
    StorageModule,
    UsersModule,
  ],
  controllers: [IngestionController],
  providers: [IngestionService],
})
export class IngestionModule {}
