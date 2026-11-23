// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { markdownDocument, type NotebookDocument } from '@/lib/notebook';
import { LooseLeafNotebook } from './loose-leaf-notebook';

let root: Root;
let container: HTMLDivElement;

function NotebookFixture() {
  const [notebook, setNotebook] = useState<NotebookDocument>({
    chapters: [{ id: 'reading', title: '文' }],
    pages: [{ id: 'poetry-note', title: '古诗词鉴赏', chapterId: null, doc: markdownDocument('## 律诗\n\n对仗与押韵。') }],
    inbox: [],
    trash: [],
  });
  const data = { courseId: 'chinese', revision: 1, updatedAt: '', document: notebook };
  return <LooseLeafNotebook courseName="语文" onGenerate={() => {}} onReference={() => {}} onLegacyVersions={() => {}} onConfirmSource={async () => {}}
    store={{
      data, status: '已保存', error: '', conflict: null,
      flush: async () => true, getCurrent: () => data, reload: async () => {},
      setEditingActive: () => {}, resolveConflict: () => {},
      update: transform => setNotebook(previous => transform(structuredClone(previous))),
    }}/>;
}

async function clickButton(scope: ParentNode, label: string) {
  const button = Array.from(scope.querySelectorAll('button')).find(element => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === label);
  expect(button, label).toBeDefined();
  await act(async () => button!.click());
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function dragEvent(target: Element, name: string) {
  const event = new Event(name, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { setData: vi.fn(), effectAllowed: '', dropEffect: '' } });
  await act(async () => target.dispatchEvent(event));
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  window.localStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<NotebookFixture/>));
  await clickButton(container, '目录');
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('creates a named group from the directory', async () => {
  await clickButton(container, '新建分组');
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.querySelector('h2')?.textContent).toBe('新建笔记分组');
  await type(dialog.querySelector('input')!, ' 现代文阅读 ');
  await clickButton(dialog, '创建分组');
  expect(container.querySelector('.loose-toc')?.textContent).toContain('现代文阅读');
});

it('lets a group name be cleared before typing a replacement', async () => {
  await clickButton(container.querySelector('.loose-toc')!, '管理分组');
  const dialog = document.querySelector('[role="dialog"]')!;
  const input = dialog.querySelector<HTMLInputElement>('input[aria-label^="分组名称："]')!;
  expect(input.value).toBe('文');
  await type(input, '');
  expect(input.value).toBe('');
  await clickButton(dialog, '完成');
  expect(container.querySelector('.loose-chapter-heading b')?.textContent).toBe('文');
  await clickButton(container.querySelector('.loose-toc')!, '管理分组');
  const nextDialog = document.querySelector('[role="dialog"]')!;
  const nextInput = nextDialog.querySelector<HTMLInputElement>('input[aria-label^="分组名称："]')!;
  await type(nextInput, '');
  await type(nextInput, '古诗文');
  await clickButton(nextDialog, '完成');
  expect(container.querySelector('.loose-chapter-heading b')?.textContent).toBe('古诗文');
});

it('moves a whole note between groups and back to ungrouped by dragging', async () => {
  const nav = container.querySelector('.loose-toc')!;
  const [reading, ungrouped] = nav.querySelectorAll('section');
  function draggableNote(group: Element) { return group.querySelector<HTMLButtonElement>('.loose-toc-note > button[draggable="true"]'); }
  const note = draggableNote(ungrouped);
  expect(note?.textContent).toContain('古诗词鉴赏');
  await dragEvent(note!, 'dragstart');
  await dragEvent(reading.querySelector('.loose-chapter-heading')!, 'dragover');
  await dragEvent(reading.querySelector('.loose-chapter-heading')!, 'drop');
  expect(draggableNote(reading)?.textContent).toContain('古诗词鉴赏');
  expect(draggableNote(ungrouped)).toBeNull();
  await dragEvent(draggableNote(reading)!, 'dragstart');
  await dragEvent(ungrouped.querySelector('.loose-chapter-heading')!, 'drop');
  expect(draggableNote(ungrouped)?.textContent).toContain('古诗词鉴赏');
});

it('renames ungrouped inline and creates a subgroup below an existing group', async () => {
  const nav = container.querySelector('.loose-toc')!;
  await clickButton(nav, '重命名分组：未分类');
  const input = nav.querySelector<HTMLInputElement>('input[aria-label="分组名称"]')!;
  expect(input.value).toBe('未分类');
  await type(input, '随手记');
  await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(nav.textContent).toContain('随手记');
  await clickButton(nav, '在文下新建子分组');
  const dialog = document.querySelector('[role="dialog"]')!;
  await type(dialog.querySelector('input')!, '古诗文');
  await clickButton(dialog, '创建分组');
  const child = nav.querySelector('[data-group-id="reading"] [data-group-level="2"]')!;
  expect(child.querySelector('.loose-toc-note')?.textContent).toContain('古诗文');
  expect(container.querySelector('.loose-edit-page h2')?.textContent).toBe('古诗文');
  await clickButton(container, '完成编辑');
  await clickButton(child, '打开分组：古诗文');
  expect(container.querySelector('.loose-paper h2')?.textContent).toBe('古诗文');
  await clickButton(container, '目录');
  const reopenedNav = container.querySelector('.loose-toc')!;

  await clickButton(reopenedNav, '新建分组');
  const rootDialog = document.querySelector('[role="dialog"]')!;
  await type(rootDialog.querySelector('input')!, '数学');
  await clickButton(rootDialog, '创建分组');
  const target = [...reopenedNav.querySelectorAll('.loose-chapter-heading')].find(heading => heading.textContent?.includes('数学'))!;
  await dragEvent(reopenedNav.querySelector('[data-group-level="2"] .loose-group-name')!, 'dragstart');
  await dragEvent(target, 'dragover');
  expect(target.getAttribute('data-drop')).toBe('inside');
  await dragEvent(target, 'drop');
  expect(target.closest('section')?.querySelector('[data-group-level="2"]')?.textContent).toContain('古诗文');
  expect(reopenedNav.querySelector('[data-group-id="reading"] [data-group-level="2"]')).toBeNull();
});

it('opens group management from the directory and deletes selected groups together', async () => {
  const nav = container.querySelector('.loose-toc')!;
  await clickButton(nav, '新建分组');
  const create = document.querySelector('[role="dialog"]')!;
  await type(create.querySelector('input')!, '数学');
  await clickButton(create, '创建分组');
  await clickButton(nav, '管理分组');
  const manage = document.querySelector('[role="dialog"]')!;
  const choices = manage.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  expect(choices).toHaveLength(2);
  await act(async () => choices.forEach(choice => choice.click()));
  await clickButton(manage, '删除所选（2）');
  expect(nav.textContent).not.toContain('数学');
  expect(nav.querySelectorAll('[data-group-id]')).toHaveLength(1);
  expect(nav.textContent).toContain('古诗词鉴赏');
});


it('drags a body heading from the outline into a different group', async () => {
  const heading = container.querySelector('.loose-toc-headings button[draggable="true"]')!;
  const group = container.querySelector('[data-group-id="reading"]')!;
  expect(heading.textContent).toContain('律诗');
  await dragEvent(heading, 'dragstart');
  await dragEvent(group.querySelector('.loose-chapter-heading')!, 'drop');
  expect(group.querySelector('.loose-toc-note')?.textContent).toContain('律诗');
  expect(container.querySelector('[data-group-id=""] .loose-toc-headings')).toBeNull();
});

it('opens the first note when clicking a group name and reserves rename for the icon', async () => {
  const nav = container.querySelector('.loose-toc')!;
  const row = nav.querySelector('[data-group-id=""] .loose-chapter-heading')!;
  expect(row.lastElementChild?.getAttribute('aria-label')).toBe('重命名分组：未分类');
  await clickButton(row, '打开分组：未分类');
  expect(container.querySelector('.loose-toc-drawer')).toBeNull();
  expect(container.querySelector('.loose-paper h2')?.textContent).toBe('古诗词鉴赏');
});

it('keeps the note until the recycle action is confirmed and exposes the inbox in more actions', async () => {
  expect(container.querySelector('.loose-save-status')?.classList.contains('sr-only')).toBe(true);
  await clickButton(container, '更多笔记操作');
  const menu = container.querySelector('.loose-menu')!;
  expect(menu.textContent).not.toContain('管理分组');
  expect(menu.textContent).not.toContain('旧提纲');
  expect([...menu.querySelectorAll('button')].every(button => button.querySelector('svg'))).toBe(true);
  await clickButton(menu, '待整理');
  const inbox = document.querySelector('[role="dialog"]')!;
  expect(inbox.textContent).toContain('待整理的笔记');
  expect(inbox.textContent).toContain('目前还没有待整理的内容');
  expect(inbox.textContent).toContain('先存到待整理');
  expect(inbox.querySelector('select')).toBeNull();
  await clickButton(inbox, '关闭窗口');

  await clickButton(container, '管理知识点：古诗词鉴赏');
  const dialog = document.querySelector('[role="dialog"]')!;
  expect([...dialog.querySelectorAll('button')].filter(button => ['上移', '下移'].includes(button.textContent ?? '')).map(button => button.disabled)).toEqual([true, true]);
  await clickButton(dialog, '移到回收区');
  expect(dialog.textContent).toContain('可在回收区恢复');
  expect(container.querySelector('.loose-paper h2')?.textContent).toBe('古诗词鉴赏');
  await clickButton(dialog, '取消');
  expect(dialog.textContent).toContain('管理这张活页');
  await clickButton(dialog, '移到回收区');
  await clickButton(dialog, '确认移到回收区');
  expect(container.querySelector('.loose-paper h2')).toBeNull();
});

it('opens a reading page directly when an existing group has no note yet', async () => {
  const nav = container.querySelector('.loose-toc')!;
  await clickButton(nav, '打开分组：文');
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector('.loose-toc-drawer')).toBeNull();
  expect(container.querySelector('.loose-edit-page')).toBeNull();
  expect(container.querySelector('.loose-paper h2')?.textContent).toBe('文');
  await clickButton(container, '目录');
  expect(container.querySelectorAll('[data-group-id="reading"] .loose-toc-note')).toHaveLength(1);
  await clickButton(container, '打开分组：文');
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector('.loose-paper h2')?.textContent).toBe('文');
});
