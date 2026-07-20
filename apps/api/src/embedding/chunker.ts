/**
 * Section-aware chunker (FR-20, PRD §13.2). Splits a document on Markdown
 * headings, then packs each section into chunks near TARGET_TOKENS, hard-capping
 * at MAX_TOKENS with OVERLAP_TOKENS carried across a split. Factsheets are
 * strongly sectioned; splitting mid-table destroys the expense-ratio and
 * allocation answers, so heading boundaries are respected first.
 *
 * Page markers: a line `<!-- page: N -->` sets the current page for chunks that
 * follow, so citations carry a page number.
 */

export const TARGET_TOKENS = 500;
export const MAX_TOKENS = 800;
export const OVERLAP_TOKENS = 80;

export interface DocChunk {
  sectionTitle: string | null;
  pageNo: number | null;
  content: string;
}

/** Cheap token estimate — ~4 chars/token, good enough for chunk sizing. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

interface Section {
  title: string | null;
  page: number | null;
  paragraphs: string[];
}

const HEADING = /^#{1,6}\s+(.*)$/;
const PAGE_MARKER = /^<!--\s*page:\s*(\d+)\s*-->$/;

function splitSections(doc: string): Section[] {
  const sections: Section[] = [];
  let current: Section = { title: null, page: null, paragraphs: [] };
  let page: number | null = null;
  let buffer: string[] = [];

  const flushParagraph = () => {
    const text = buffer.join('\n').trim();
    if (text) current.paragraphs.push(text);
    buffer = [];
  };
  const flushSection = () => {
    flushParagraph();
    if (current.paragraphs.length) sections.push(current);
  };

  for (const line of doc.split('\n')) {
    const pageM = PAGE_MARKER.exec(line.trim());
    if (pageM) {
      page = Number(pageM[1]);
      continue;
    }
    const headM = HEADING.exec(line);
    if (headM) {
      flushSection();
      current = { title: headM[1].trim(), page, paragraphs: [] };
      continue;
    }
    if (line.trim() === '') {
      flushParagraph();
    } else {
      buffer.push(line);
    }
    current.page = page;
  }
  flushSection();
  return sections;
}

/** Pack a section's paragraphs into chunks, splitting oversized ones with overlap. */
function packSection(section: Section): DocChunk[] {
  const chunks: DocChunk[] = [];
  let acc: string[] = [];
  let accTokens = 0;

  const emit = () => {
    const content = acc.join('\n\n').trim();
    if (content) {
      chunks.push({
        sectionTitle: section.title,
        pageNo: section.page,
        content,
      });
    }
    acc = [];
    accTokens = 0;
  };

  for (const para of section.paragraphs) {
    const paraTokens = estimateTokens(para);

    if (paraTokens > MAX_TOKENS) {
      emit();
      chunks.push(...splitOversized(para, section));
      continue;
    }
    if (accTokens + paraTokens > TARGET_TOKENS && acc.length > 0) {
      emit();
    }
    acc.push(para);
    accTokens += paraTokens;
  }
  emit();
  return chunks;
}

/** Split a single oversized paragraph at word boundaries, MAX with OVERLAP. */
function splitOversized(para: string, section: Section): DocChunk[] {
  const words = para.split(/\s+/);
  const maxChars = MAX_TOKENS * 4;
  const overlapChars = OVERLAP_TOKENS * 4;
  const chunks: DocChunk[] = [];

  let start = 0;
  while (start < words.length) {
    let end = start;
    let len = 0;
    while (end < words.length && len + words[end].length + 1 <= maxChars) {
      len += words[end].length + 1;
      end++;
    }
    chunks.push({
      sectionTitle: section.title,
      pageNo: section.page,
      content: words.slice(start, end).join(' '),
    });
    if (end >= words.length) break;
    // Step back by ~overlap worth of words.
    const overlapWords = Math.max(1, Math.floor(overlapChars / 6));
    start = Math.max(end - overlapWords, start + 1);
  }
  return chunks;
}

export function chunkDocument(doc: string): DocChunk[] {
  return splitSections(doc).flatMap(packSection);
}
