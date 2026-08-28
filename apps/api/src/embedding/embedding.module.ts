import { Module } from '@nestjs/common';
import { BedrockEmbeddingProvider } from './providers/bedrock.embedding';
import {
  EMBEDDING_PROVIDER,
  resolveEmbeddingProviderName,
} from './providers/embedding.provider';
import { HashingEmbeddingProvider } from './providers/hashing.embedding';
import { OpenAiEmbeddingProvider } from './providers/openai.embedding';

@Module({
  providers: [
    OpenAiEmbeddingProvider,
    BedrockEmbeddingProvider,
    HashingEmbeddingProvider,
    {
      provide: EMBEDDING_PROVIDER,
      inject: [
        OpenAiEmbeddingProvider,
        BedrockEmbeddingProvider,
        HashingEmbeddingProvider,
      ],
      useFactory: (
        openai: OpenAiEmbeddingProvider,
        bedrock: BedrockEmbeddingProvider,
        hashing: HashingEmbeddingProvider,
      ) => {
        switch (resolveEmbeddingProviderName()) {
          case 'bedrock':
            return bedrock;
          case 'openai':
            return openai;
          default:
            return hashing;
        }
      },
    },
  ],
  exports: [EMBEDDING_PROVIDER],
})
export class EmbeddingModule {}
