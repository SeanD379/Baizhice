import { expect, it } from 'vitest';
import { emptyDocument, type NotebookDocument } from './notebook';
import { moveDirectoryItem, notebookDirectoryGroups, orderedNotebookPages } from './notebook-directory';
import { validateNotebook } from './notebook-store';

function sample(): NotebookDocument {
  return {
    chapters: [
      { id: 'a', title: '语文' }, { id: 'sub', title: '诗词', parentId: 'a' },
      { id: 'child', title: '唐诗', parentId: 'sub' }, { id: 'b', title: '数学' },
      { id: 'other', title: '代数', parentId: 'b' },
    ],
    pages: [
      { id: 'one', title: '笔记一', chapterId: 'child', doc: emptyDocument() },
      { id: 'two', title: '笔记二', chapterId: 'child', doc: emptyDocument() },
      { id: 'three', title: '笔记三', chapterId: null, doc: emptyDocument() },
    ],
    inbox: [], trash: [],
  };
}

it('keeps root groups at root and carries child groups and notes under a new parent', () => {
  const doc = sample();
  expect(moveDirectoryItem(doc, { kind: 'group', id: 'a' }, { kind: 'group', id: 'other', position: 'inside' })).toBe(false);
  expect(moveDirectoryItem(doc, { kind: 'group', id: 'sub' }, { kind: 'group', id: 'child', position: 'inside' })).toBe(false);
  expect(moveDirectoryItem(doc, { kind: 'group', id: 'sub' }, { kind: 'group', id: 'other', position: 'inside' })).toBe(false);
  expect(moveDirectoryItem(doc, { kind: 'group', id: 'sub' }, { kind: 'group', id: 'b', position: 'inside' })).toBe(true);
  const saved = validateNotebook(doc);
  expect(saved.chapters.find(group => group.id === 'sub')?.parentId).toBe('b');
  expect(saved.chapters.find(group => group.id === 'child')?.parentId).toBe('sub');
  expect(saved.pages[0].chapterId).toBe('child');
});

it('orders top-level and ungrouped sections and allows pages to change order or group', () => {
  const doc = sample();
  doc.ungrouped = { title: '随手记' };
  expect(moveDirectoryItem(doc, { kind: 'group', id: '' }, { kind: 'group', id: 'a', position: 'before' })).toBe(true);
  expect(moveDirectoryItem(doc, { kind: 'group', id: 'b' }, { kind: 'group', id: 'a', position: 'before' })).toBe(true);
  expect(notebookDirectoryGroups(validateNotebook(doc)).filter(group => !group.parentId).map(group => group.title)).toEqual(['随手记', '数学', '语文']);
  expect(moveDirectoryItem(doc, { kind: 'page', id: 'two' }, { kind: 'page', id: 'one', position: 'before' })).toBe(true);
  expect(orderedNotebookPages(doc).map(page => page.id)).toEqual(['three', 'two', 'one']);
  expect(moveDirectoryItem(doc, { kind: 'page', id: 'one' }, { kind: 'page', id: 'three', position: 'before' })).toBe(true);
  expect(doc.pages.find(page => page.id === 'one')?.chapterId).toBeNull();
  expect(orderedNotebookPages(doc).map(page => page.id)).toEqual(['one', 'three', 'two']);
});

it('rejects persisted directories with a cycle, a missing parent, or a fourth level', () => {
  const doc = sample();
  expect(() => validateNotebook({ ...doc, chapters: [...doc.chapters, { id: 'extra', title: '四级', parentId: 'child' }] })).toThrow();
  expect(() => validateNotebook({ ...doc, chapters: [{ id: 'a', title: '错误', parentId: 'missing' }], pages: [] })).toThrow();
  expect(() => validateNotebook({ ...doc, chapters: [{ id: 'a', title: '甲', parentId: 'b' }, { id: 'b', title: '乙', parentId: 'a' }], pages: [] })).toThrow();
});

it('moves a heading section and its child headings into a group as a new note', () => {
  const doc = sample();
  const heading = (level: number, text: string) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
  const paragraph = { type: 'paragraph', content: [{ type: 'text', text: '正文' }] };
  doc.pages[0].doc.content = [heading(1, '诗体'), heading(2, '近体诗'), paragraph, heading(3, '律诗'), heading(2, '古体诗')];
  expect(moveDirectoryItem(doc, { kind: 'heading', id: 'entry', pageId: 'one', docIndex: 1 }, { kind: 'group', id: 'a', position: 'inside' })).toBe(true);
  expect(doc.pages[0].doc.content).toEqual([heading(1, '诗体'), heading(2, '古体诗')]);
  expect(doc.pages.at(-1)).toMatchObject({ title: '近体诗', chapterId: 'a', doc: { content: [heading(1, '近体诗'), paragraph, heading(2, '律诗')] } });
});
