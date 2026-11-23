// @vitest-environment jsdom
import { act } from 'react';
import type { Editor } from '@tiptap/core';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NotebookContent, SourceNote } from './notebook-content';
import { NotebookEditor } from './notebook-editor';
import { LooseLeafNotebook } from './loose-leaf-notebook';
import type { NotebookStore } from './use-notebook';
import type { NotebookOrigin, RichNode } from '@/lib/notebook';

let container: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const origin: NotebookOrigin = { kind: 'ai', label: 'AI 整理 · 个人修订', refs: [{ materialId: 'word', name: '概念.docx', page: 2, snippet: '汇率' }], needsReview: true, generation: { provider: 'DeepSeek', model: 'test', draftId: 'd', contentOrigin: 'ai-supplement' } };

it('gives heading text the same row structure in the editor and reader', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  const doc: RichNode = {
    type: 'doc',
    content: [1, 2, 3].map(level => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: `标题 ${level}` }] })),
  };
  await act(async () => root.render(<><NotebookContent node={doc}/><NotebookEditor document={doc} onChange={vi.fn()} historyContainer={{ current: null }}/></>));
  expect([...container.querySelectorAll('[data-heading-level] > .notebook-heading-text')].map(node => node.textContent)).toEqual(['标题 1', '标题 2', '标题 3']);
  await vi.waitFor(() => {
    expect([...container.querySelectorAll('.tiptap :is(h1,h2,h3) > .notebook-heading-text')].map(node => node.textContent)).toEqual(['标题 1', '标题 2', '标题 3']);
  });
});

it('preserves headings when switching a list item between numbering, a quote and a heading level', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const doc: RichNode = {
    type: 'doc',
    content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '含公式的标题' }, { type: 'inlineMath', attrs: { latex: 'y=ax+b' } }] }],
  };
  await act(async () => root.render(<NotebookEditor document={doc} onChange={vi.fn()} historyContainer={{ current: null }}/>));
  const editor = (container.querySelector('.tiptap') as HTMLElement & { editor: Editor }).editor;
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 0, top: 0, right: 0, bottom: 0 });
  await act(async () => {
    editor.commands.setTextSelection(2);
    expect(editor.commands.toggleOrderedList()).toBe(true);
  });
  const item = () => (editor.getJSON() as RichNode).content?.[0]?.content?.[0];
  expect(item()?.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 2 } });
  await act(async () => { expect(editor.commands.toggleBlockquote()).toBe(true); });
  expect(item()?.content?.[0]?.type).toBe('blockquote');
  await act(async () => { expect(editor.commands.setHeading({ level: 3 })).toBe(true); });
  expect(item()?.content?.[0]?.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 3 }, content: doc.content?.[0].content });
  await act(async () => editor.view.focus());
  const trigger = document.querySelector<HTMLButtonElement>('[aria-label="插入或调整内容"]')!;
  await act(async () => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  const listMenu = [...document.querySelectorAll('[role="menuitem"]')].find(element => element.textContent === '列表')!;
  await act(async () => listMenu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })));
  await act(async () => document.querySelector<HTMLElement>('[role="menuitem"][aria-label="实心圆"]')!.click());
  expect(editor.state.doc.firstChild?.type.name).toBe('bulletList');
  expect(item()?.content?.[0]?.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 3 } });
  await act(async () => { expect(editor.commands.toggleBlockquote()).toBe(true); });
  expect(item()?.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 3 } });
});

it('opens the actual continuation from a level-three outline entry', async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  const heading = (text: string, level: number): RichNode => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] });
  const doc: RichNode = { type: 'doc', content: [
    heading('第一层', 1),
    ...Array.from({ length: 26 }, () => ({ type: 'paragraph', content: [{ type: 'text', text: '一行正文' }] })),
    heading('第二层', 2),
    heading('后页定位标题', 3),
  ] };
  const data: NonNullable<NotebookStore['data']> = {
    courseId: 'course', revision: 1, updatedAt: '',
    document: { pages: [{ id: 'note', chapterId: null, title: '活页', doc }], chapters: [], inbox: [], trash: [] },
  };
  const store: NotebookStore = {
    data, status: '已保存', error: '', conflict: null, update: vi.fn(), flush: vi.fn(async () => true),
    reload: vi.fn(async () => undefined), getCurrent: () => data, resolveConflict: vi.fn(), setEditingActive: vi.fn(),
  };
  await act(async () => root.render(<LooseLeafNotebook store={store} courseName="课程" onGenerate={vi.fn()} onReference={vi.fn()} onLegacyVersions={vi.fn()} onConfirmSource={vi.fn()}/>));
  const button = [...container.querySelectorAll('button')].find(element => element.textContent === '目录')!;
  await act(async () => button.click());
  const childHeading = '.loose-toc-heading[data-level="3"] .loose-toc-jump';
  const toggle = container.querySelector<HTMLButtonElement>('button[aria-label="折叠 第二层"]')!;
  await act(async () => toggle.click());
  expect(container.querySelector(childHeading)).toBeNull();
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  await act(async () => toggle.click());
  const entry = container.querySelector<HTMLButtonElement>(childHeading)!;
  expect(entry.querySelector('small')?.textContent).toBe('2 页');
  expect(container.querySelector('.loose-paper [data-heading-level="3"]')).toBeNull();
  await act(async () => entry.click());
  expect(container.querySelector('.loose-paper [data-heading-level="3"]')?.textContent).toBe('后页定位标题');
  expect(container.querySelector('.loose-paper')?.getAttribute('aria-label')).toContain('第 2 页');
});

it('opens the existing image file in a larger view without editing the note', async () => {
  const source = '/api/notebook-assets/abc-123.png';
  const edit = vi.fn();
  await act(async () => root.render(<div onDoubleClick={edit}><NotebookContent node={{ type: 'image', attrs: { src: source, alt: '课堂板书' } }}/></div>));
  const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="查看大图 课堂板书"]')!;
  expect(trigger.querySelector('img')?.getAttribute('src')).toContain(source);
  await act(async () => trigger.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  expect(edit).not.toHaveBeenCalled();
  await act(async () => trigger.click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector('img')?.getAttribute('src')).toContain(source);
  await act(async () => dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭窗口"]')!.click());
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it('offers the full image while it is selected in the notebook editor', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const source = '/api/notebook-assets/abc-123.png';
  const doc: RichNode = { type: 'doc', content: [{ type: 'image', attrs: { src: source, alt: '课堂板书' } }] };
  await act(async () => root.render(<NotebookEditor document={doc} onChange={vi.fn()} historyContainer={{ current: null }}/>));
  const editor = (container.querySelector('.tiptap') as HTMLElement & { editor: Editor }).editor;
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 0, top: 0, right: 0, bottom: 0 });
  await act(async () => { editor.commands.setNodeSelection(0); editor.view.focus(); });
  const trigger = document.querySelector<HTMLButtonElement>('[aria-label="插入或调整内容"]')!;
  await act(async () => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
  const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(element => element.textContent === '查看大图')!;
  await act(async () => entry.click());
  expect(document.querySelector('[role="dialog"] img')?.getAttribute('src')).toContain(source);
});

it('toggles one divider at the selected paragraph boundary without inserting a blank paragraph', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
  const content: RichNode[] = ['第一段', '第二段'].map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] }));
  const doc: RichNode = { type: 'doc', content };
  await act(async () => root.render(<NotebookEditor document={doc} onChange={vi.fn()} historyContainer={{ current: null }}/>));
  const editor = (container.querySelector('.tiptap') as HTMLElement & { editor: Editor }).editor;
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 0, top: 0, right: 0, bottom: 0 });
  async function chooseDivider(label: string) {
    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="插入或调整内容"]')!;
    await act(async () => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    const action = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(element => element.textContent === label)!;
    await act(async () => action.click());
  }
  await act(async () => { editor.commands.setTextSelection(2); editor.view.focus(); });
  await chooseDivider('分隔线');
  expect((editor.getJSON() as RichNode).content).toEqual([content[0], { type: 'horizontalRule' }, content[1]]);
  await chooseDivider('取消分隔线');
  expect((editor.getJSON() as RichNode).content).toEqual(content);
  await act(async () => editor.commands.setTextSelection(editor.state.doc.content.size - 1));
  await chooseDivider('分隔线');
  expect((editor.getJSON() as RichNode).content).toEqual([...content, { type: 'horizontalRule' }]);
  await act(async () => editor.commands.enter());
  expect((editor.getJSON() as RichNode).content).toEqual([...content, { type: 'horizontalRule' }, { type: 'paragraph' }]);
});

it('shows supplementary content and question provenance before and after human confirmation', async () => {
  const onReference = vi.fn(), onConfirm = vi.fn();
  await act(async () => root.render(<SourceNote origin={origin} onReference={onReference} onConfirm={onConfirm}/>));
  expect(container.textContent).toContain('AI 补充解释 · 个人修订 · 待核对');
  expect(container.textContent).toContain('提问出处，非答案依据');
  await act(async () => container.querySelector<HTMLButtonElement>('button')!.click());
  expect(onReference).toHaveBeenCalledWith(origin.refs[0]);
  await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '我已核对')!.click());
  expect(onConfirm).toHaveBeenCalledOnce();
  await act(async () => root.render(<SourceNote origin={{ ...origin, label: '审核完成', needsReview: false }} onReference={onReference} onConfirm={onConfirm}/>));
  expect(container.textContent).toContain('AI 补充解释'); expect(container.textContent).toContain('提问出处，非答案依据');
  expect(container.textContent).not.toContain('待核对'); expect(container.textContent).not.toContain('我已核对');
});
it('marks old generated notes as source organization without changing non AI source names', async () => {
  await act(async () => root.render(<SourceNote origin={{ ...origin, generation: { provider: 'DeepSeek', model: 'old', draftId: 'old' } }}/>));
  expect(container.textContent).toContain('原文整理 · 个人修订'); expect(container.textContent).not.toContain('提问出处');
  await act(async () => root.render(<SourceNote origin={{ ...origin, kind: 'material', generation: undefined, label: '讲义摘录' }}/>));
  expect(container.textContent).toContain('讲义摘录');
});
it('collapses repeated file references into one entry while preserving every original jump', async () => {
  const refs = Array.from({ length: 10 }, (_, index) => ({ ...origin.refs[0], page: index + 2, location: 'paragraph' as const })), onReference = vi.fn();
  await act(async () => root.render(<SourceNote origin={{ ...origin, refs }} onReference={onReference}/>));
  const details = container.querySelector('details')!;
  expect(details.open).toBe(false); expect(details.querySelector('summary')?.textContent).toBe('概念.docx10 处出处');
  expect(details.querySelectorAll('strong')).toHaveLength(1); expect(details.querySelectorAll('button')).toHaveLength(10);
  details.open = true;
  await act(async () => details.querySelectorAll<HTMLButtonElement>('button')[7].click());
  expect(onReference).toHaveBeenCalledWith(refs[7]);
});
