import './config/pg-date';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app/app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));

  // The browser never reaches the API directly — Next rewrites /api/* to it, and
  // in deployment an ALB sits in front of that. Without trust proxy, req.ip is
  // the proxy's address for every caller, so the per-IP arm of the rate limiter
  // (SessionOrIpThrottlerGuard, the fallback for visitors with no session
  // cookie) collapses into a single shared bucket — one anonymous client can
  // exhaust the limit for everyone, which is the denial-of-wallet case the guard
  // exists to prevent (Q-5).
  //
  // The value is a hop count, not `true`: express then reads the address that
  // many entries from the right of X-Forwarded-For, so a client cannot promote a
  // forged address by prepending to the header.
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

  app.use(cookieParser());
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
  });
  app.enableShutdownHooks();
  const port = process.env.PORT ? Number(process.env.PORT) : 3001;
  await app.listen(port);
  app.get(Logger).log(`API listening on http://localhost:${port}/api`);
}

bootstrap();
