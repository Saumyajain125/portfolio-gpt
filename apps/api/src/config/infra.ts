import { LoggerModule } from 'nestjs-pino';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';

/** Shared pino config — API and worker log identically (redaction + corr id). */
export function loggerModule() {
  return LoggerModule.forRoot({
    pinoHttp: {
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string) ?? randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      // PAN / folio / email / passwords must never reach logs (PRD §17.1).
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
          'req.body.passwordEnc',
          'req.body.pan',
          'req.body.email',
        ],
        censor: '[REDACTED]',
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' },
      level: process.env.LOG_LEVEL ?? 'info',
    },
  });
}

/** Shared TypeORM connection for both entrypoints. */
export function typeOrmModule() {
  return TypeOrmModule.forRoot({
    type: 'postgres',
    url:
      process.env.DATABASE_URL ??
      'postgres://portfolio:portfolio@localhost:5432/portfolio',
    autoLoadEntities: true,
    synchronize: false,
  });
}
