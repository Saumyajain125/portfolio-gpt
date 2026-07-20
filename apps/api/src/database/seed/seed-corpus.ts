import 'dotenv/config';
import '../../config/pg-date';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { typeOrmModule } from '../../config/infra';
import { CorpusIndexer } from '../../retrieval/corpus-indexer.service';
import { RetrievalModule } from '../../retrieval/retrieval.module';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), typeOrmModule(), RetrievalModule],
})
class CorpusSeedModule {}

/** Index the synthetic corpus into doc_chunks. Run: `npm run seed:corpus`. */
async function run() {
  const app = await NestFactory.createApplicationContext(CorpusSeedModule, {
    logger: ['error', 'warn'],
  });
  const result = await app.get(CorpusIndexer).indexAll();
  // eslint-disable-next-line no-console
  console.log(`Indexed ${result.documents} documents into ${result.chunks} chunks.`);
  await app.close();
}

run().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
