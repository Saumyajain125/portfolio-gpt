import { ServiceUnavailableException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { HealthController } from './health.controller';

const dbThat = (behaviour: () => Promise<unknown>) =>
  ({ query: behaviour }) as unknown as DataSource;

const UP = dbThat(async () => [{ '?column?': 1 }]);
const DOWN = dbThat(async () => {
  throw new Error('ECONNREFUSED');
});

describe('GET /health/ready', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('returns ready when Postgres answers', async () => {
    await expect(new HealthController(UP).ready()).resolves.toEqual({
      status: 'ready',
      db: 'up',
    });
  });

  /**
   * The whole point of this endpoint: `GET /health` returns 200 with a status
   * body even when the database is down, so an ALB pointed at it keeps routing
   * traffic to a task that cannot serve a single request.
   */
  it('returns 503 when Postgres is down', async () => {
    const c = new HealthController(DOWN);
    await expect(c.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(c.ready()).rejects.toMatchObject({
      response: { status: 'not_ready', db: 'down' },
    });
  });

  it('does not hang when the database never answers', async () => {
    const stalled = dbThat(() => new Promise(() => {}));
    await expect(new HealthController(stalled).ready()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  }, 10_000);

  /**
   * Readiness must not fail on shared dependencies the instance does not need to
   * answer a question: doing so pulls every task out of the load balancer at
   * once, escalating a partial outage into a total one. Chat only needs the
   * database; Redis being unreachable degrades uploads alone.
   */
  it('stays ready when Redis and the model provider are unconfigured', async () => {
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.LLM_PROVIDER;

    await expect(new HealthController(UP).ready()).resolves.toMatchObject({
      status: 'ready',
    });
  });
});

describe('GET /health', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('reports the active provider so a deploy can be confirmed', async () => {
    process.env.LLM_PROVIDER = 'bedrock';
    process.env.BEDROCK_REGION = 'us-east-1';

    const body = await new HealthController(UP).health();
    expect(body.llmProvider).toBe('bedrock');
    expect(body.llm).toBe('up');
    expect(body.db).toBe('up');
  });

  it('still answers 200 with a status body when the database is down', async () => {
    const body = await new HealthController(DOWN).health();
    expect(body.db).toBe('down');
  });

  /**
   * Observed for real: a Bedrock bearer token pasted into ANTHROPIC_API_KEY.
   * It is non-empty, so a presence check called it "up" while every chat 401'd —
   * the health endpoint pointing away from the actual fault.
   */
  it('flags a key that is not an Anthropic key as misconfigured', async () => {
    process.env.LLM_PROVIDER = 'anthropic';
    process.env.ANTHROPIC_API_KEY = 'bedrock-api-key-YmVkcm9jay5hbWF6b25hd3M=';

    expect((await new HealthController(UP).health()).llm).toBe('misconfigured');
  });

  it('accepts a well-formed Anthropic key', async () => {
    process.env.LLM_PROVIDER = 'anthropic';
    process.env.ANTHROPIC_API_KEY = 'sk-ant-api03-xxxxxxxx';

    expect((await new HealthController(UP).health()).llm).toBe('up');
  });

  it('does not shape-check the key when the provider is bedrock', async () => {
    process.env.LLM_PROVIDER = 'bedrock';
    process.env.BEDROCK_REGION = 'ap-south-1';
    process.env.ANTHROPIC_API_KEY = 'bedrock-api-key-YmVkcm9jaw==';

    expect((await new HealthController(UP).health()).llm).toBe('up');
  });

  it('reports bedrock as unconfigured without a region', async () => {
    process.env.LLM_PROVIDER = 'bedrock';
    delete process.env.BEDROCK_REGION;
    delete process.env.AWS_REGION;
    delete process.env.AWS_DEFAULT_REGION;

    expect((await new HealthController(UP).health()).llm).toBe('not_configured');
  });
});
