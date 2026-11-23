import { formatGeneratedNotebook, richText, type KnowledgePage, type NotebookDocument, type NotebookOrigin, type RichNode } from './notebook';
export const notebookRowsPerSheet = 24;

export function notebookTextColumns(width: number, lineHeight: number) {
  return Math.max(1, Math.floor(width / (lineHeight / 2 + 4)));
}

export type ReadingPiece = { node: RichNode; origin?: NotebookOrigin; sourceId?: string; index: number; generated?: boolean; docIndex?: number };
export type LeafSheet = { id: string; page: KnowledgePage; pieces: ReadingPiece[]; continuation: number };
export type NotebookOutlineHeading = {
  id: string;
  title: string;
  level: number;
  sheetIndex: number;
  pieceIndex: number;
  headingIndex: number;
  docIndex?: number;
  children: NotebookOutlineHeading[];
};

function collectHeadings(node: RichNode): RichNode[] {
  if (node.type === 'heading') return [node];
  return node.content?.flatMap(collectHeadings) ?? [];
}

export function buildNotebookOutline(sheets: LeafSheet[]): Map<string, NotebookOutlineHeading[]> {
  const outlines = new Map<string, NotebookOutlineHeading[]>();
  let pageId: string | undefined;
  let ordinal = 0;
  const parents: NotebookOutlineHeading[] = [];

  for (const [sheetIndex, sheet] of sheets.entries()) {
    if (sheet.page.id !== pageId) {
      pageId = sheet.page.id;
      ordinal = 0;
      parents.length = 0;
      outlines.set(pageId, []);
    }
    for (const piece of sheet.pieces) {
      for (const [headingIndex, node] of collectHeadings(piece.node).entries()) {
        const level = Number(node.attrs?.level ?? 2);
        if (![1, 2, 3].includes(level)) continue;
        const title = richText(node).trim();
        if (!title) continue;
        const entry: NotebookOutlineHeading = {
          id: `${pageId}:${ordinal++}`,
          title, level, sheetIndex, pieceIndex: piece.index, headingIndex, docIndex: piece.docIndex, children: [],
        };
        while (parents.length && parents[parents.length - 1].level >= level) parents.pop();
        (parents.at(-1)?.children ?? outlines.get(pageId)!).push(entry);
        parents.push(entry);
      }
    }
  }
  return outlines;
}
function splitParagraph(node: RichNode, columns?: number): RichNode[] {
  if (node.type === 'bulletList' || node.type === 'orderedList') return (node.content ?? []).map((item, index) => ({ ...node, ...(node.type === 'orderedList' ? { attrs: { ...node.attrs, start: Number(node.attrs?.start ?? 1) + index } } : {}), content: [item] }));
  if (node.type === 'blockquote') return (node.content ?? []).flatMap(child => splitParagraph(child, columns)).map(part => ({ ...node, content: [part] }));
  if (node.type !== 'paragraph' || (!columns && richText(node).length < 480)) return [node];
  const limit = columns ? Math.min(400, columns * (notebookRowsPerSheet - 2)) : 400;
  const pieces: RichNode[] = [], children: RichNode[] = [];
  let length = 0;
  const flush = () => { if (children.length) { pieces.push({ ...node, content: children.splice(0) }); length = 0; } };
  for (const child of node.content ?? []) {
    if (child.type !== 'text') {
      children.push(child);
      length += child.type === 'hardBreak' && columns ? columns - length % columns : richText(child).length;
      if (columns && length >= limit) flush();
      continue;
    }
    let characters = Array.from(child.text ?? '');
    while (characters.length) {
      if (length >= limit) flush();
      const chunk = characters.splice(0, Math.max(1, limit - length));
      children.push({ ...child, text: chunk.join('') }); length += chunk.length;
      if (characters.length) flush();
    }
  }
  flush(); return pieces.length ? pieces : [node];
}
export function readingPieces(page: KnowledgePage, columns?: number): ReadingPiece[] {
  const result: Omit<ReadingPiece, 'index'>[] = [];
  for (const [docIndex, node] of (formatGeneratedNotebook(page.doc).content ?? []).entries()) {
    if (node.type === 'sourceBlock') {
      const origin = node.attrs?.origin as NotebookOrigin | undefined;
      const content = (node.content ?? []).flatMap(child => splitParagraph(child, columns));
      content.forEach((part, index) => result.push({ node: part, ...(origin?.kind === 'ai' || origin?.generation ? { generated: true } : {}), ...(index === content.length - 1 ? { origin, sourceId: String(node.attrs?.id ?? '') } : {}) }));
    } else result.push(...splitParagraph(node, columns).map(node => ({ node, docIndex: node.type === 'heading' ? docIndex : undefined })));
  }
  return result.map((piece, index) => ({ ...piece, index }));
}
export function buildLeafSheets(document: NotebookDocument, width: number, heights: Record<string, number>, height: number | ((page: KnowledgePage) => number) = 520, rows?: { lineHeight: number; columns: number }): LeafSheet[] {
  const sheets: LeafSheet[] = [];
  const { lineHeight, columns } = rows ?? {};
  for (const page of document.pages) {
    const configuredHeight = typeof height === 'function' ? height(page) : height;
    const availableHeight = lineHeight ? Math.min(configuredHeight, notebookRowsPerSheet * lineHeight) : configuredHeight;
    const pieces = readingPieces(page, columns); let current: ReadingPiece[] = [], used = 0, continuation = 0;
    const flush = () => { sheets.push({ id: `${page.id}:${current[0]?.index ?? 0}`, page, pieces: current, continuation: continuation++ }); current = []; used = 0; };
    const sizes = pieces.map(piece => {
      const measured = heights[`${page.id}:${piece.index}`];
      if (!lineHeight || !columns) return measured ?? (32 + Math.ceil(richText(piece.node).length / Math.max(12, Math.floor(width / 16))) * 27 + (piece.origin ? 70 : 0));
      const estimatedLines = Math.max(1, Math.ceil(richText(piece.node).length / columns)) + (piece.origin ? 3 : 0);
      return Math.max(1, measured === undefined ? estimatedLines : Math.ceil(measured / lineHeight)) * lineHeight;
    });
    for (const [index, piece] of pieces.entries()) {
      const size = sizes[index], following = piece.node.type === 'heading' ? sizes[index + 1] ?? 0 : 0;
      if (current.length && used + size + following > availableHeight) flush();
      current.push(piece); used += size;
    }
    if (current.length || !pieces.length) flush();
  }
  return sheets;
}
