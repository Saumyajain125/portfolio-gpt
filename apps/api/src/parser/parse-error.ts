import type { ParseErrorCode } from 'shared';

/** Carries a machine-readable code from the parser up to the worker (PRD §11.2). */
export class ParseError extends Error {
  constructor(
    readonly code: ParseErrorCode,
    message?: string,
  ) {
    super(message ?? code);
    this.name = 'ParseError';
  }
}
