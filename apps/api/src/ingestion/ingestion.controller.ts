import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CryptoService } from '../crypto/crypto.service';
import { UsersService } from '../users/users.service';
import { IngestionService } from './ingestion.service';
import { MAX_PDF_BYTES, validatePdfUpload } from './pdf-validation';

@Controller('documents')
export class IngestionController {
  constructor(
    private readonly ingestion: IngestionService,
    private readonly users: UsersService,
    private readonly crypto: CryptoService,
  ) {}

  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post()
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_PDF_BYTES } }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    validatePdfUpload(file);
    const password = this.resolvePassword(req);
    if (!password) {
      throw new BadRequestException('A statement password is required.');
    }

    const user = await this.users.resolveFromRequest(req, res);
    const result = await this.ingestion.upload(user.id, file!, password);

    // 202 for a fresh async parse; 200 when an identical upload is reused (FR-07).
    res.status(result.duplicate ? 200 : 202);
    return { documentId: result.documentId, status: result.status };
  }

  /**
   * Prefer the RSA-encrypted `passwordEnc` (the browser masks the password before
   * it touches the wire); fall back to plaintext `password` for curl/CI/tests.
   */
  private resolvePassword(req: Request): string {
    const enc = req.body?.passwordEnc as string | undefined;
    if (enc) {
      try {
        return this.crypto.decryptPassword(enc);
      } catch {
        throw new BadRequestException('Could not read the encrypted password.');
      }
    }
    return (req.body?.password as string) ?? '';
  }

  @Get(':id')
  async status(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    const user = await this.users.peekFromRequest(req);
    if (!user) throw new BadRequestException('No active session.');
    return this.ingestion.getStatus(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ): Promise<void> {
    const user = await this.users.peekFromRequest(req);
    if (!user) throw new BadRequestException('No active session.');
    await this.ingestion.delete(user.id, id);
  }
}
