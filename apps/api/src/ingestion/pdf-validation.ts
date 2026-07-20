import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB (FR-01)
const PDF_MAGIC = Buffer.from('%PDF-');

/** MIME + magic-byte + size validation for an uploaded CAS (FR-01). */
export function validatePdfUpload(file?: Express.Multer.File): void {
  if (!file) throw new BadRequestException('No file uploaded (field: file).');
  if (file.size > MAX_PDF_BYTES) {
    throw new PayloadTooLargeException('PDF exceeds the 10 MB limit.');
  }
  if (file.mimetype !== 'application/pdf') {
    throw new BadRequestException('Only application/pdf uploads are accepted.');
  }
  if (!file.buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC)) {
    throw new BadRequestException('File is not a valid PDF.');
  }
}
