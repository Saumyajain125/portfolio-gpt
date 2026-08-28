import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Logger } from 'nestjs-pino';
import { LessThan, Not, Repository } from 'typeorm';
import { Document } from '../database/entities';
import { StorageService } from '../storage/storage.service';

/**
 * Deletes raw CAS PDFs 24 hours after upload (FR-08, §17.3). Derived structured
 * data is retained; only the source object is removed. A backstop to the S3
 * lifecycle rule so it also works on MinIO locally. Runs hourly; after deleting
 * an object its s3_key is blanked so it's never revisited.
 */
@Injectable()
export class CleanupService {
  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    private readonly storage: StorageService,
    private readonly logger: Logger,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async sweep(): Promise<void> {
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const stale = await this.documents.find({
      where: { createdAt: LessThan(cutoff), s3Key: Not('') },
      select: ['id', 's3Key'],
    });

    let deleted = 0;
    for (const doc of stale) {
      if (!doc.s3Key.startsWith('raw/')) continue; // skip demo/eval placeholders
      try {
        await this.storage.delete(doc.s3Key);
      } catch {
        // object may already be gone via the S3 lifecycle rule — proceed
      }
      await this.documents.update(doc.id, { s3Key: '' });
      deleted++;
    }
    if (deleted > 0) this.logger.log({ deleted }, 'swept expired raw PDFs');
  }
}
