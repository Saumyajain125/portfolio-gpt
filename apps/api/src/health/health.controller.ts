import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { InjectDataSource } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { DataSource } from 'typeorm';

type DepStatus = 'up' | 'down' | 'not_configured' | 'misconfigured';

/**
 * Bound so a stalled dependency cannot hold the request open past the load
 * balancer's own timeout — a hung check should read as "down", not as a health
 * endpoint that never answers.
 */
const PROBE_TIMEOUT_MS = 2000;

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
   * Readiness for a load-balancer health check: 200 when this task can serve,
   * 503 when it cannot. `GET /health` always returns 200 with a status body, so
   * pointing an ALB at it marks a task with a dead database as healthy.
   *
   * Only Postgres gates readiness. Redis, S3 and the model provider are
   * deliberately excluded: a task with Redis down still answers chat questions
   * (only uploads fail), and failing readiness on a shared dependency takes
   * *every* task out of the load balancer at once — turning a partial outage
   * into a total one. Readiness answers "can this instance serve?", not "is the
   * whole system well?" — that is what `GET /health` is for.
   */
  @Get('ready')
  async ready(): Promise<{ status: 'ready'; db: DepStatus }> {
    const db = await this.checkDb();
    if (db !== 'up') {
      throw new ServiceUnavailableException({ status: 'not_ready', db });
    }
    return { status: 'ready', db };
  }

  /**
   * Config presence only — no live call. Bedrock credentials resolve through the
   * async AWS provider chain (task role, SSO, IMDS), so all we can assert here is
   * that a region is resolvable; auth failures surface on the first request.
   */
  private checkLlm(provider: string): DepStatus {
    if (provider === 'stub') return 'up';
    if (provider === 'bedrock' || provider === 'nova') {
      const region =
        process.env.BEDROCK_REGION ??
        process.env.AWS_REGION ??
        process.env.AWS_DEFAULT_REGION;
      return region ? 'up' : 'not_configured';
    }
    // Shape-checked, not merely present. A Bedrock bearer token pasted into
    // ANTHROPIC_API_KEY is non-empty, so a presence check reports "up" while
    // every request 401s — the health endpoint actively pointing away from the
    // real fault. First-party keys are `sk-ant-…`.
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) return 'not_configured';
    return key.startsWith('sk-ant-') ? 'up' : 'misconfigured';
  }

  private async checkDb(): Promise<DepStatus> {
    try {
      await withTimeout(this.db.query('SELECT 1'));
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
      await withTimeout(redis.connect().then(() => redis.ping()));
      return 'up';
    } catch {
      return 'down';
    } finally {
      redis.disconnect();
    }
  }
}

/** Reject rather than hang. A pool exhausted by a stalled DB never settles. */
function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('health probe timed out')),
        PROBE_TIMEOUT_MS,
      );
    }),
  ]).finally(() => clearTimeout(timer)) as Promise<T>;
}
