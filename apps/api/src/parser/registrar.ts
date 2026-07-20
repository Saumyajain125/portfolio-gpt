import { ParseError } from './parse-error';
import type { PdfText, Registrar } from './types';

/**
 * Detect the registrar from header signatures with no user input (FR-03).
 * CAMS and KFintech CAS documents carry distinctive branding/wording on page 1.
 */
export function detectRegistrar(pdf: PdfText): Registrar {
  const head = pdf.pages.slice(0, 2).join('\n').toLowerCase();

  const camsHits =
    /\bcams\b|computer age management|camsonline|cams mailback/.test(head);
  const kfinHits =
    /kfintech|kfin technologies|karvy|kfinkart|mfs\.kfintech/.test(head);

  if (kfinHits && !camsHits) return 'KFINTECH';
  if (camsHits && !kfinHits) return 'CAMS';
  // Consolidated statements name both registrars in boilerplate; fall back to
  // whichever brand appears first in the body.
  if (camsHits && kfinHits) {
    return head.indexOf('kfin') < head.indexOf('cams') ? 'KFINTECH' : 'CAMS';
  }
  throw new ParseError('ERR_FORMAT', 'Unrecognised registrar layout.');
}
