import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CORPUS_FACTS, renderFactsheet } from './corpus.data';

/**
 * Emit the corpus as browsable files under corpus/: one Markdown factsheet per
 * scheme plus a manifest. The indexer reads CORPUS_FACTS directly; these files
 * are the human-readable deliverable. Run: `npm run corpus:build`.
 */
const outDir = process.argv[2] ?? 'corpus';
mkdirSync(join(outDir, 'factsheets'), { recursive: true });

const manifest = CORPUS_FACTS.map((f) => {
  writeFileSync(join(outDir, 'factsheets', `${f.docId}.md`), renderFactsheet(f));
  return {
    doc_id: f.docId,
    scheme_code: f.schemeCode,
    doc_type: 'FACTSHEET',
    title: f.title,
    source_url: f.sourceUrl,
    file: `factsheets/${f.docId}.md`,
  };
});

writeFileSync(
  join(outDir, 'manifest.json'),
  JSON.stringify(
    {
      note: 'Synthetic factsheet stand-ins for the demo schemes — realistic but fabricated values, free of copyright. source_url points at the real fund page for provenance.',
      documents: manifest,
    },
    null,
    2,
  ) + '\n',
);

// eslint-disable-next-line no-console
console.log(`Wrote ${manifest.length} factsheets + manifest.json to ${outDir}/`);
