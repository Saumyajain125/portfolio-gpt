import { Module } from '@nestjs/common';
import { EMBEDDING_PROVIDER } from './providers/embedding.provider';
import { HashingEmbeddingProvider } from './providers/hashing.embedding';
import { OpenAiEmbeddingProvider } from './providers/openai.embedding';

@Module({
  providers: [
    OpenAiEmbeddingProvider,
    HashingEmbeddingProvider,
    {
      provide: EMBEDDING_PROVIDER,
      inject: [OpenAiEmbeddingProvider, HashingEmbeddingProvider],
      useFactory: (openai: OpenAiEmbeddingProvider, hashing: HashingEmbeddingProvider) => {
        const choice = process.env.EMBEDDING_PROVIDER;
        if (choice === 'hashing') return hashing;
        if (choice === 'openai' || process.env.OPENAI_API_KEY) return openai;
        // Keyless dev default.
        return hashing;
      },
    },
  ],
  exports: [EMBEDDING_PROVIDER],
})
export class EmbeddingModule {}
