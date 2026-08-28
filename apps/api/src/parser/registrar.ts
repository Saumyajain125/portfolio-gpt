import { ParseError } from './parse-error';
import type { PdfText, Registrar } from './types';

/**
 * Detect the registrar from header signatures with no user input (FR-03).
 * CAMS and KFintech CAS documents carry distinctive branding/wording on page 1.
 */
const CAMS_RE = /\bcams\b|computer age management|camsonline|cams mailback/;
const KFIN_RE = /kfintech|kfin technologies|karvy|kfinkart|mfs\.kfintech/;

export function detectRegistrar(pdf: PdfText): Registrar {
  const head = pdf.pages.slice(0, 2).join('\n').toLowerCase();

  const cams = CAMS_RE.exec(head);
  const kfin = KFIN_RE.exec(head);

  if (kfin && !cams) return 'KFINTECH';
  if (cams && !kfin) return 'CAMS';
  // Consolidated statements name both registrars in boilerplate; fall back to
  // whichever brand appears first in the body.
  //
  // Compare the positions of the signatures that actually matched, not of fixed
  // substrings: a statement branded "KFintech" that mentions "Computer Age
  // Management" spells neither "cams" nor necessarily "kfin" where you'd guess,
  // and indexOf returning -1 for the absent one made the earlier comparison pick
  // the wrong registrar outright.
  if (cams && kfin) return kfin.index < cams.index ? 'KFINTECH' : 'CAMS';

  throw new ParseError('ERR_FORMAT', 'Unrecognised registrar layout.');
}
