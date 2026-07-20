import 'dotenv/config';
import { DataSource } from 'typeorm';

/**
 * Standalone DataSource for migrations (`npm run migrate`). The Nest app
 * configures its own connection in AppModule; keep the URL logic identical.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  url:
    process.env.DATABASE_URL ??
    'postgres://portfolio:portfolio@localhost:5432/portfolio',
  migrations: [__dirname + '/migrations/*.ts'],
  logging: ['error', 'migration'],
});
