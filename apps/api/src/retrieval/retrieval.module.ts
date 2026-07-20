import { Module } from '@nestjs/common';
import { EmbeddingModule } from '../embedding/embedding.module';
import { CorpusIndexer } from './corpus-indexer.service';
import { RetrievalService } from './retrieval.service';

@Module({
  imports: [EmbeddingModule],
  providers: [RetrievalService, CorpusIndexer],
  exports: [RetrievalService, CorpusIndexer],
})
export class RetrievalModule {}
