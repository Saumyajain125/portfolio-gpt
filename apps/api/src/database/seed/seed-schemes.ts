import 'dotenv/config';
import { AppDataSource } from '../data-source';
import { Scheme } from '../entities';
import { SEED_SCHEMES } from './schemes.data';

/** Idempotent upsert of the scheme reference table. Run: `npm run seed:schemes`. */
async function run() {
  await AppDataSource.initialize();
  const repo = AppDataSource.getRepository(Scheme);
  for (const s of SEED_SCHEMES) {
    await repo
      .createQueryBuilder()
      .insert()
      .values(s)
      .orUpdate(
        ['name', 'amc', 'category', 'sub_category', 'market_cap', 'isin', 'aliases'],
        ['scheme_code'],
      )
      .execute();
  }
  // eslint-disable-next-line no-console
  console.log(`Seeded ${SEED_SCHEMES.length} schemes.`);
  await AppDataSource.destroy();
}

run().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
