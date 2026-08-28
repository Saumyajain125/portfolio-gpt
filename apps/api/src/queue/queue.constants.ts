export const CAS_PARSE_QUEUE = 'cas-parse';

/**
 * Parse job payload. The CAS password lives here (Redis) for the job duration
 * only — never persisted to Postgres, never logged (PRD §17.1). Success drops
 * the payload via `removeOnComplete`; terminal failure scrubs `password` in
 * cas-parse.processor before the job is retained under `removeOnFail`.
 */
export interface ParseJob {
  documentId: string;
  userId: string;
  s3Key: string;
  password: string;
}
