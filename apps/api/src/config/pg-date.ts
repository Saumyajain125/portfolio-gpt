import { types } from 'pg';

/**
 * Return Postgres `date` (OID 1082) as the raw 'YYYY-MM-DD' string instead of a
 * JS Date. node-postgres otherwise parses dates at the local timezone, which
 * shifts a statement date like 2024-03-31 across the IST/UTC boundary. All our
 * date handling is string-based, so keep it that way. Imported for side effect
 * at every entrypoint (main, worker, data-source).
 */
types.setTypeParser(1082, (value: string) => value);
