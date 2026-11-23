import { richText, type NotebookChapter, type NotebookDocument, type RichNode } from './notebook';

export const maxNotebookGroupDepth = 3;

export type DirectoryItem = { kind: 'group' | 'page'; id: string } | { kind: 'heading'; id: string; pageId: string; docIndex: number };
export type DirectoryDrop = DirectoryItem & { position: 'before' | 'inside' | 'after' };

export function notebookDirectoryGroups(document: NotebookDocument): NotebookChapter[] {
  const groups = [...document.chapters];
  const position = document.ungrouped?.position;
  const roots = groups.flatMap((group, index) => group.parentId ? [] : [index]);
  const index = position === undefined ? groups.length : roots[position] ?? groups.length;
  groups.splice(index, 0, { id: '', title: document.ungrouped?.title ?? '未分类' });
  return groups;
}

export function notebookGroupDepth(chapters: Map<string, NotebookChapter>, id: string | null | undefined): number {
  let depth = 0;
  while (id) {
    const chapter = chapters.get(id);
    if (!chapter || ++depth > maxNotebookGroupDepth) return Infinity;
    id = chapter.parentId;
  }
  return depth;
}

export function orderedNotebookPages(document: NotebookDocument) {
  const groups = notebookDirectoryGroups(document);
  function collect(parentId: string | null = null): NotebookDocument['pages'] {
    return groups.filter(group => (group.parentId ?? null) === parentId).flatMap(group => [
      ...(group.id ? collect(group.id) : []),
      ...document.pages.filter(page => (page.chapterId ?? '') === group.id),
    ]);
  }
  return collect();
}

function groupDestination(groups: NotebookChapter[], source: NotebookChapter, target: NotebookChapter, position: DirectoryDrop['position']) {
  const parentId = position === 'inside' ? target.id : target.parentId ?? null;
  if ((position === 'inside' && !target.id) || (!source.parentId && parentId)) return undefined;

  const byId = new Map(groups.map(group => [group.id, group]));
  let ancestor = parentId;
  while (ancestor) {
    if (ancestor === source.id) return undefined;
    ancestor = byId.get(ancestor)?.parentId ?? null;
  }
  function height(id: string): number {
    return 1 + Math.max(0, ...groups.filter(group => group.parentId === id).map(group => height(group.id)));
  }
  if (notebookGroupDepth(byId, parentId) + height(source.id) > maxNotebookGroupDepth) return undefined;
  return parentId;
}

export function removeNotebookGroups(document: NotebookDocument, ids: ReadonlySet<string>) {
  const groups = notebookDirectoryGroups(document);
  const byId = new Map(groups.map(group => [group.id, group]));
  function survivingParent(parentId: string | null | undefined) {
    while (parentId && ids.has(parentId)) parentId = byId.get(parentId)?.parentId;
    return parentId ?? null;
  }
  const remaining = groups.filter(group => !ids.has(group.id)).map(group =>
    group.parentId && ids.has(group.parentId) ? { ...group, parentId: survivingParent(group.parentId) } : group);
  document.chapters = remaining.filter(group => group.id);
  if (document.ungrouped?.position !== undefined) {
    document.ungrouped.position = remaining.filter(group => !group.parentId).findIndex(group => !group.id);
  }
  document.pages.forEach(page => { if (page.chapterId && ids.has(page.chapterId)) page.chapterId = null; });
}

function headingLevel(node?: RichNode) {
  return node?.type === 'heading' ? Number(node.attrs?.level ?? 2) : 0;
}

function sectionEnd(nodes: RichNode[], start: number, level: number) {
  const next = nodes.findIndex((node, index) => index > start && headingLevel(node) > 0 && headingLevel(node) <= level);
  return next < 0 ? nodes.length : next;
}

function moveHeadingSection(document: NotebookDocument, source: Extract<DirectoryItem, { kind: 'heading' }>, target: DirectoryDrop): (() => void) | undefined {
  const page = document.pages.find(page => page.id === source.pageId);
  const nodes = page?.doc.content ?? [];
  const first = nodes[source.docIndex];
  const level = headingLevel(first);
  if (!page || !level) return;
  const end = sectionEnd(nodes, source.docIndex, level);

  const destination = target.kind === 'group' ? undefined : document.pages.find(page => page.id === (target.kind === 'heading' ? target.pageId : target.id));
  if (target.kind === 'group') {
    if (target.position !== 'inside' || (target.id && !document.chapters.some(group => group.id === target.id)) || document.pages.length >= 2000) return;
  } else if (!destination) return;

  const targetNodes = destination?.doc.content ?? [];
  let insertion = targetNodes.length;
  let destinationLevel = 1;
  if (target.kind === 'heading') {
    const targetLevel = headingLevel(targetNodes[target.docIndex]);
    if (!targetLevel || (page === destination && target.docIndex >= source.docIndex && target.docIndex < end)) return;
    destinationLevel = targetLevel + Number(target.position === 'inside');
    insertion = target.position === 'before' ? target.docIndex : sectionEnd(targetNodes, target.docIndex, targetLevel);
  }
  const offset = destinationLevel - level;
  const section = nodes.slice(source.docIndex, end);
  if (section.some(node => headingLevel(node) && headingLevel(node) + offset > 3)) return;
  return () => {
    const moved = section.map(node => headingLevel(node) && offset ? { ...node, attrs: { ...node.attrs, level: headingLevel(node) + offset } } : node);
    const remaining = nodes.slice(0, source.docIndex).concat(nodes.slice(end));
    page.doc = { ...page.doc, content: remaining.length ? remaining : [{ type: 'paragraph' }] };
    if (!destination) {
      document.pages.push({ id: crypto.randomUUID(), title: richText(first).trim().slice(0, 120), chapterId: target.id || null, doc: { type: 'doc', content: moved } });
      return;
    }
    const content = page === destination ? remaining : [...targetNodes];
    const index = page === destination && insertion >= end ? insertion - section.length : insertion;
    content.splice(index, 0, ...moved);
    destination.doc = { ...destination.doc, content };
  };
}

function directoryMove(document: NotebookDocument, source: DirectoryItem, target: DirectoryDrop): (() => void) | undefined {
  if (source.kind === target.kind && source.id === target.id) return;
  if (source.kind === 'heading') return moveHeadingSection(document, source, target);
  if (target.kind === 'heading') return;
  if (source.kind === 'page') {
    const page = document.pages.find(page => page.id === source.id);
    if (!page) return;
    const sibling = target.kind === 'page' && document.pages.find(page => page.id === target.id);
    if (target.kind === 'page' && (!sibling || target.position === 'inside')) return;
    if (target.kind === 'group' && (target.position !== 'inside' || (target.id && !document.chapters.some(group => group.id === target.id)))) return;
    return () => {
      page.chapterId = sibling ? sibling.chapterId : target.id || null;
      document.pages = document.pages.filter(item => item.id !== page.id);
      const index = sibling ? document.pages.indexOf(sibling) + Number(target.position === 'after') : document.pages.length;
      document.pages.splice(index, 0, page);
    };
  }
  if (target.kind !== 'group') return;
  const groups = notebookDirectoryGroups(document);
  const group = groups.find(group => group.id === source.id);
  const neighbor = groups.find(group => group.id === target.id);
  if (!group || !neighbor) return;
  const parentId = groupDestination(groups, group, neighbor, target.position);
  if (parentId === undefined) return;
  return () => {
    const reordered = groups.filter(item => item.id !== group.id);
    const index = target.position === 'inside' ? reordered.length : reordered.indexOf(neighbor) + Number(target.position === 'after');
    reordered.splice(index, 0, { ...group, parentId });
    document.chapters = reordered.filter(item => item.id);
    if (!group.parentId || !parentId) {
      document.ungrouped = { ...document.ungrouped, position: reordered.filter(item => !item.parentId).findIndex(item => !item.id) };
    }
  };
}

export function canMoveDirectoryItem(document: NotebookDocument, source: DirectoryItem, target: DirectoryDrop) {
  return !!directoryMove(document, source, target);
}

export function moveDirectoryItem(document: NotebookDocument, source: DirectoryItem, target: DirectoryDrop) {
  const move = directoryMove(document, source, target);
  if (!move) return false;
  move();
  return true;
}
