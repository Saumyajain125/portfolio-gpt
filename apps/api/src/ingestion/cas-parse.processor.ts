import { Processor, WorkerHost } from '@nestjs/bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Job, UnrecoverableError } from 'bullmq';
import { Logger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { RETRIABLE_PARSE_ERRORS, type ParseErrorCode } from 'shared';
import { Document, type ParseWarning } from '../database/entities';
import { CasParserService } from '../parser/cas-parser.service';
import { ParseError } from '../parser/parse-error';
import { CAS_PARSE_QUEUE, type ParseJob } from '../queue/queue.constants';
import { StorageService } from '../storage/storage.service';
import { PortfolioWriter } from './portfolio-writer.service';

/**
 * CAS parse worker (PRD §11 reference sketch). Decrypt → detect → extract →
 * reconcile → single-transaction DB write. Permanent failures set FAILED and
 * are not retried; transient failures (ERR_TIMEOUT/ERR_STORAGE) exhaust the
 * queue's 3 attempts before being marked FAILED (FR-05, FR-06).
 */
@Processor(CAS_PARSE_QUEUE, { concurrency: 2 })
export class CasParseProcessor extends WorkerHost {
  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    private readonly storage: StorageService,
    private readonly parser: CasParserService,
    private readonly writer: PortfolioWriter,
    private readonly logger: Logger,
  ) {
    super();
  }

  async process(job: Job<ParseJob>): Promise<void> {
    const { documentId, userId, s3Key, password } = job.data;
    await this.documents.update(documentId, { status: 'PARSING' });

    try {
      let pdf: Buffer;
      try {
        pdf = await this.storage.get(s3Key);
      } catch {
        throw new ParseError('ERR_STORAGE', 'Could not read the stored PDF.');
      }

      const { statement, warnings } = await this.parser.parse(pdf, password);
      const write = await this.writer.write(userId, documentId, statement);

      const allWarnings: ParseWarning[] = [...warnings];
      if (write.skippedSchemes.length) {
        allWarnings.push({
          code: 'ERR_FORMAT',
          detail: `Unmatched schemes skipped: ${write.skippedSchemes.join('; ')}.`,
        });
      }

      await this.documents.update(documentId, {
        status: 'PARSED',
        registrar: statement.registrar,
        statementFrom: statement.statementFrom,
        statementTo: statement.statementTo,
        warnings: allWarnings,
        errorCode: null,
        parsedAt: new Date(),
      });
      this.logger.log(
        { documentId, ...write, warnings: allWarnings.length },
        'CAS parsed',
      );
    } catch (err) {
      await this.handleFailure(job, documentId, err);
    }
  }

  private async handleFailure(
    job: Job<ParseJob>,
    documentId: string,
    err: unknown,
  ): Promise<void> {
    const code: ParseErrorCode =
      err instanceof ParseError ? err.code : 'ERR_STORAGE';
    const retriable = RETRIABLE_PARSE_ERRORS.has(code);
    const attemptsLeft = job.attemptsMade + 1 < (job.opts.attempts ?? 1);

    this.logger.warn(
      {
        documentId,
        code,
        reason: err instanceof Error ? err.message : String(err),
        attempt: job.attemptsMade + 1,
        retriable,
      },
      'CAS parse failed',
    );

    if (retriable && attemptsLeft) {
      // Leave status PARSING; let BullMQ retry with backoff.
      throw err instanceof Error ? err : new Error(code);
    }

    await this.documents.update(documentId, { status: 'FAILED', errorCode: code });

    // `removeOnFail` keeps the last 50 failed jobs for diagnosis, and their data
    // includes the CAS password — which must never outlive the job (PRD §17.1).
    // Success drops the payload via removeOnComplete; this is the failure path's
    // equivalent, scrubbing the secret while keeping the job for debugging.
    try {
      await job.updateData({ ...job.data, password: '' });
    } catch (scrubErr) {
      this.logger.error(
        { documentId, err: scrubErr },
        'could not scrub password from failed job payload',
      );
    }

    // Stop further retries — the outcome is recorded on the document row.
    throw new UnrecoverableError(code);
  }
}
