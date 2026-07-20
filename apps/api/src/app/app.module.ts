import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { randomUUID } from 'node:crypto';
import { AgentModule } from '../agent/agent.module';
import { ChatModule } from '../chat/chat.module';
import { HealthModule } from '../health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    LoggerModule.forRoot({
      pinoHttp: {
        // Correlation id: honour an incoming x-request-id, mint one otherwise.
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
            'req.body.pan',
            'req.body.email',
          ],
          censor: '[REDACTED]',
        },
        autoLogging: { ignore: (req) => req.url === '/api/health' },
        level: process.env.LOG_LEVEL ?? 'info',
      },
    }),
    TypeOrmModule.forRoot({
      type: 'postgres',
      url:
        process.env.DATABASE_URL ??
        'postgres://portfolio:portfolio@localhost:5432/portfolio',
      autoLoadEntities: true,
      synchronize: false, // schema changes only via migrations
    }),
    AgentModule,
    ChatModule,
    HealthModule,
  ],
})
export class AppModule {}
