import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Queue } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';
import { Repository } from 'typeorm';
import { Document, Folio, Holding, Transaction } from '../database/entities';
import { CAS_PARSE_QUEUE, type ParseJob } from '../queue/queue.constants';
import { StorageService } from '../storage/storage.service';

export interface UploadResult {
  documentId: string;
  status: Document['status'];
  duplicate: boolean;
}

@Injectable()
export class IngestionService {
  constructor(
    @InjectRepository(Document) private readonly documents: Repository<Document>,
    @InjectRepository(Folio) private readonly folios: Repository<Folio>,
    @InjectRepository(Holding) private readonly holdings: Repository<Holding>,
    @InjectRepository(Transaction)
    private readonly transactions: Repository<Transaction>,
    @InjectQueue(CAS_PARSE_QUEUE) private readonly parseQueue: Queue<ParseJob>,
    private readonly storage: StorageService,
  ) {}

  async upload(
    userId: string,
    file: Express.Multer.File,
    password: string,
  ): Promise<UploadResult> {
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');

    // Idempotent re-upload: same content for the same user reuses the row (FR-07)
    // — but only when that row is an outcome worth reusing.
    //
    // What counts is whether the document actually produced holdings, not what
    // its status column says. A statement the parser could not read was recorded
    // as PARSED with nothing in it, so re-uploading the very same file returned
    // that empty row without ever running the parser again: the upload reported
    // "0 holdings imported" instantly, and no amount of fixing the parser could
    // change the answer. A prior attempt that yielded nothing is retried, and so
    // is a FAILED one; only work still in flight or a parse that produced
    // holdings short-circuits.
    const existing = await this.documents.findOne({
      where: { userId, fileHash },
    });
    if (existing) {
      const inFlight =
        existing.status === 'QUEUED' || existing.status === 'PARSING';
      const produced =
        existing.status === 'PARSED' &&
        (await this.holdingsForDocument(userId, existing.id)) > 0;

      if (inFlight || produced) {
        return {
          documentId: existing.id,
          status: existing.status,
          duplicate: true,
        };
      }
      await this.delete(userId, existing.id);
    }

    const documentId = randomUUID();
    const s3Key = `raw/${userId}/${documentId}.pdf`;
    await this.storage.put(s3Key, file.buffer, 'application/pdf');

    const doc = await this.documents.save(
      this.documents.create({
        id: documentId,
        userId,
        s3Key,
        fileHash,
        status: 'QUEUED',
      }),
    );

    // Password travels in the job payload (Redis) only — never persisted here.
    await this.parseQueue.add(
      'parse',
      { documentId, userId, s3Key, password },
      { jobId: documentId },
    );

    return { documentId: doc.id, status: doc.status, duplicate: false };
  }

  async getStatus(userId: string, documentId: string) {
    const doc = await this.documents.findOne({
      where: { id: documentId, userId },
    });
    if (!doc) throw new NotFoundException('Document not found.');

    const holdingsCount =
      doc.status === 'PARSED'
        ? await this.holdingsForDocument(userId, documentId)
        : 0;

    return {
      status: doc.status,
      registrar: doc.registrar,
      holdingsCount,
      warnings: doc.warnings,
      errorCode: doc.errorCode,
    };
  }

  /**
   * Holdings written by *this* document, not everything the user owns. Counting
   * per-user made the upload dialog report the demo portfolio's nine holdings as
   * "9 holdings imported" for a statement that had produced none.
   */
  private async holdingsForDocument(
    userId: string,
    documentId: string,
  ): Promise<number> {
    return this.holdings
      .createQueryBuilder('h')
      .innerJoin('folios', 'f', 'f.id = h.folio_id')
      .where('h.user_id = :userId', { userId })
      .andWhere('f.document_id = :documentId', { documentId })
      .getCount();
  }

  /** Delete a statement and its derived data; raw object removed too (§17.3). */
  async delete(userId: string, documentId: string): Promise<void> {
    const doc = await this.documents.findOne({
      where: { id: documentId, userId },
    });
    if (!doc) throw new NotFoundException('Document not found.');

    const folios = await this.folios.find({ where: { documentId } });
    const folioIds = folios.map((f) => f.id);
    if (folioIds.length) {
      await this.transactions.delete(folioIds.map((id) => ({ folioId: id })));
      await this.holdings.delete(folioIds.map((id) => ({ folioId: id })));
    }
    await this.folios.delete({ documentId });
    await this.documents.delete({ id: documentId, userId });

    try {
      await this.storage.delete(doc.s3Key);
    } catch {
      // object may already be gone (24h lifecycle); deletion is best-effort
    }
  }
}
