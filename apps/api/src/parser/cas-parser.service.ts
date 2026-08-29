import { Injectable } from '@nestjs/common';
import type { ParseWarning } from '../database/entities';
import { extractCams } from './cams.extractor';
import { extractKfintech } from './kfintech.extractor';
import { ParseError } from './parse-error';
import { PdfTextExtractor } from './pdf-text.extractor';
import { reconcile } from './reconcile';
import { detectRegistrar } from './registrar';
import { SchemeNormaliser } from './scheme-normaliser';
import { extractSummary, isSummaryStatement } from './summary-extractor';
import type { ParsedStatement } from './types';

export interface ParseOutcome {
  statement: ParsedStatement;
  warnings: ParseWarning[];
}

/**
 * Reject a statement we decrypted and read but could not actually understand.
 *
 * Extraction returning nothing used to flow through as success: the document was
 * marked PARSED with an empty warning list, the upload UI reported done, and the
 * sidebar stayed empty with nothing anywhere saying why. A layout we can't read
 * is a parse failure (ERR_FORMAT) and has to be reported as one — the whole point
 * of the taxonomy is that the user is told which of the two it was.
 *
 * A folio that matched no scheme blocks is dropped during extraction, so an
 * empty folio list covers both "no folio line matched" and "folios matched but
 * their ledger blocks did not" — `npm run cas:layout` tells the two apart.
 */
export function assertExtracted(statement: ParsedStatement): void {
  if (statement.folios.length === 0) {
    throw new ParseError(
      'ERR_FORMAT',
      'Statement decrypted, but no folios with holdings matched the expected ' +
        'layout.',
    );
  }

  if (!statement.asOf) {
    throw new ParseError(
      'ERR_FORMAT',
      'Statement decrypted, but no valuation date was found — holdings cannot ' +
        'be dated.',
    );
  }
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
    // Two different documents share the CAS name. The summary is a holdings
    // table with no ledger; the detailed statement is folio → scheme → ledger
    // blocks. They share no structure, so the layout decides the extractor —
    // the registrar only decides which detailed dialect to use.
    const statement = isSummaryStatement(text)
      ? extractSummary(text, registrar)
      : registrar === 'CAMS'
        ? extractCams(text)
        : extractKfintech(text);
    assertExtracted(statement);
    await this.normaliser.normalise(statement);
    const warnings = reconcile(statement);
    return { statement, warnings };
  }
}
