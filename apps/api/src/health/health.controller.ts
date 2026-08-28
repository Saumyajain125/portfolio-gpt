import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';

type DepStatus = 'up' | 'down' | 'not_configured';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  @Get()
  async health(): Promise<{
    db: DepStatus;
    redis: DepStatus;
    s3: DepStatus;
    llm: DepStatus;
    llmProvider: string;
  }> {
    const [db, redis] = await Promise.all([this.checkDb(), this.checkRedis()]);
    const llmProvider = process.env.LLM_PROVIDER ?? 'anthropic';
    return {
      db,
      redis,
      s3: process.env.S3_BUCKET ? 'up' : 'not_configured',
      llm: this.checkLlm(llmProvider),
      // Surfaced so a deploy can be confirmed to be on the transport it thinks
      // it is — an unset LLM_PROVIDER silently means the direct Anthropic API.
      llmProvider,
    };
  }

  /**
   * Config presence only — no live call. Bedrock credentials resolve through the
   * async AWS provider chain (task role, SSO, IMDS), so all we can assert here is
   * that a region is resolvable; auth failures surface on the first request.
   */
  private checkLlm(provider: string): DepStatus {
    if (provider === 'stub') return 'up';
    if (provider === 'bedrock') {
      const region =
        process.env.BEDROCK_REGION ??
        process.env.AWS_REGION ??
        process.env.AWS_DEFAULT_REGION;
      return region ? 'up' : 'not_configured';
    }
    return process.env.ANTHROPIC_API_KEY ? 'up' : 'not_configured';
  }

  private async checkDb(): Promise<DepStatus> {
    try {
      await this.db.query('SELECT 1');
      return 'up';
    } catch {
      return 'down';
    }
  }

  private async checkRedis(): Promise<DepStatus> {
    const redis = new Redis(
      process.env.REDIS_URL ?? 'redis://localhost:6379',
      { lazyConnect: true, connectTimeout: 1000, maxRetriesPerRequest: 0 },
    );
    try {
      await redis.connect();
      await redis.ping();
      return 'up';
    } catch {
      return 'down';
    } finally {
      redis.disconnect();
    }
  }
}
