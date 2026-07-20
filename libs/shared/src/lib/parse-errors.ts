/** Parse failure taxonomy — docs/API-SPEC.md / PRD §11.2. */

export const PARSE_ERROR_CODES = [
  'ERR_PASSWORD',
  'ERR_FORMAT',
  'ERR_ENCRYPTED',
  'ERR_RECONCILE',
  'ERR_TIMEOUT',
  'ERR_STORAGE',
] as const;

export type ParseErrorCode = (typeof PARSE_ERROR_CODES)[number];

/** Only transient failures are retried (3x exponential backoff). */
export const RETRIABLE_PARSE_ERRORS: ReadonlySet<ParseErrorCode> = new Set([
  'ERR_TIMEOUT',
  'ERR_STORAGE',
]);

export const PARSE_ERROR_MESSAGES: Record<ParseErrorCode, string> = {
  ERR_PASSWORD:
    "That password didn't open the statement. Try the one on your CAS email.",
  ERR_FORMAT:
    "This looks like a statement we don't support yet (CAMS and KFintech only).",
  ERR_ENCRYPTED: "This PDF uses encryption we can't open.",
  ERR_RECONCILE:
    "Parsed with warnings — some balances didn't reconcile. Review before trusting totals.",
  ERR_TIMEOUT: 'Taking longer than expected — retrying.',
  ERR_STORAGE: 'Temporary storage issue — retrying.',
};

export type DocumentStatus = 'QUEUED' | 'PARSING' | 'PARSED' | 'FAILED';
