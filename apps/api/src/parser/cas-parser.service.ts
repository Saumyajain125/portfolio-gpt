import { Injectable } from '@nestjs/common';
import type { ParseWarning } from '../database/entities';
import { extractCams } from './cams.extractor';
import { extractKfintech } from './kfintech.extractor';
import { PdfTextExtractor } from './pdf-text.extractor';
import { reconcile } from './reconcile';
import { detectRegistrar } from './registrar';
import { SchemeNormaliser } from './scheme-normaliser';
import type { ParsedStatement } from './types';

export interface ParseOutcome {
  statement: ParsedStatement;
  warnings: ParseWarning[];
}

/**
 * Orchestrates the parse pipeline (PRD §11.1): decrypt → detect registrar →
 * three-pass extract → normalise scheme codes → reconcile. Throws ParseError
 * with a taxonomy code on failure; the worker maps that to status + retry.
 */
@Injectable()
export class CasParserService {
  constructor(
    private readonly pdfText: PdfTextExtractor,
    private readonly normaliser: SchemeNormaliser,
  ) {}

  async parse(pdf: Buffer, password: string): Promise<ParseOutcome> {
    const text = await this.pdfText.extract(pdf, password);
    const registrar = detectRegistrar(text);
    const statement =
      registrar === 'CAMS' ? extractCams(text) : extractKfintech(text);
    await this.normaliser.normalise(statement);
    const warnings = reconcile(statement);
    return { statement, warnings };
  }
}
