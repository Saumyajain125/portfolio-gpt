import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';

type DepStatus = 'up' | 'down' | 'not_configured';

@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  @Get()
  async health(): Promise<{
    db: DepStatus;
    redis: DepStatus;
    s3: DepStatus;
    llm: DepStatus;
  }> {
    const [db, redis] = await Promise.all([this.checkDb(), this.checkRedis()]);
    return {
      db,
      redis,
      s3: process.env.S3_BUCKET ? 'up' : 'not_configured',
      llm:
        process.env.LLM_PROVIDER === 'stub'
          ? 'up'
          : process.env.ANTHROPIC_API_KEY
            ? 'up'
            : 'not_configured',
    };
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
