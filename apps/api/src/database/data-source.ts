import 'dotenv/config';
import '../config/pg-date';
import { DataSource } from 'typeorm';
import {
  Document,
  Folio,
  Holding,
  Scheme,
  Transaction,
  User,
} from './entities';

/**
 * Standalone DataSource for migrations (`npm run migrate`) and seed scripts.
 * The Nest app configures its own connection in AppModule; keep the URL identical.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  url:
    process.env.DATABASE_URL ??
    'postgres://portfolio:portfolio@localhost:5432/portfolio',
  entities: [User, Scheme, Document, Folio, Holding, Transaction],
  migrations: [__dirname + '/migrations/*.ts'],
  logging: ['error', 'migration'],
});
