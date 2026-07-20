export const CAS_PARSE_QUEUE = 'cas-parse';

/**
 * Parse job payload. The CAS password lives here (Redis) for the job duration
 * only — never persisted to Postgres, never logged (PRD §17.1). BullMQ job data
 * is removed on completion via removeOnComplete.
 */
export interface ParseJob {
  documentId: string;
  userId: string;
  s3Key: string;
  password: string;
}
