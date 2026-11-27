// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { sourceDocument } from '@/lib/notebook';
import type { OriginalQuestion, QuestionBankData } from '@/lib/question-bank-types';
import type { Material } from '@/lib/types';
import { KnowledgePracticeAi } from './knowledge-practice-ai';

const material = (id: string): Material => ({ id, courseId: 'english', name: `${id}.docx`, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 10, fixture: null, chapter: '语法', status: 'extracted', excluded: false, origin: 'upload', createdAt: '2026-11-27' });
const sources = ['时态', '代词'].map(material);
const pages = sources.flatMap(file => [false, true].map(needsReview => ({
  id: `${file.id}:${needsReview}`,
  title: `${file.id}${needsReview ? '待核对' : '已核对'}`,
  chapterId: 'chapter',
  doc: sourceDocument('所选知识点正文', { kind: 'material', label: '原文整理', needsReview, refs: [{ materialId: file.id, name: file.name, page: 1, snippet: '所选知识点正文' }] }, file.id),
})));
const question: OriginalQuestion = { id: 'knowledge:batch:q1', materialId: '代词', number: '1', section: '语法', kind: 'fill', prompt: 'Fill in the correct pronoun.', context: '', options: [], answer: 'you', answerSource: 'ai', explanation: '用第二人称代词。', criteria: [], topics: ['代词'], warnings: [], origin: 'variant', practiceArea: 'knowledge', practiceReview: 'pending', knowledgeSource: { pageIds: ['代词:false'], fingerprint: 'source' }, sources: [{ name: '代词.docx', page: 1, snippet: '所选知识点正文', location: 'paragraph' }] };
let root: Root, container: HTMLDivElement, bank: QuestionBankData | undefined, guest: boolean;
const onOpen = vi.fn();
const requests: Array<Record<string, unknown>> = [];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); sessionStorage.clear(); onOpen.mockReset(); requests.length = 0; bank = undefined; guest = false;
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    const body = options?.body && JSON.parse(String(options.body));
    if (body) requests.push(body);
    if (body?.action === 'generate-knowledge') {
      bank = { id: 'bank', materialId: question.materialId, name: '代词.docx', sourceHash: 'source', revision: 1, state: 'ready', error: '', updatedAt: 'test', progress: { done: 1, total: 1 }, questions: [question] };
      return Response.json({ bank, questionIds: [question.id] });
    }
    if (body?.action === 'review-knowledge') {
      bank = { ...bank!, revision: 2, questions: [{ ...question, practiceReview: 'approved' }] };
      return Response.json({ bank });
    }
    if (body?.action === 'original-load') return Response.json({ scope: 'round' });
    if (url.startsWith('/api/question-banks')) return Response.json({ banks: bank ? [bank] : [], configured: !guest, guest });
    if (url.startsWith('/api/notebooks/')) return Response.json({ document: { chapters: [{ id: 'chapter', title: '语法' }], pages, inbox: [], trash: [] } });
    return Response.json({ withheldMaterials: [] });
  }));
});

afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

async function render() {
  await act(async () => root.render(<KnowledgePracticeAi courseId="english" materials={sources} hasLegacyVersion={false} onOpen={onOpen} onSource={() => undefined}/>));
}
async function change(field: HTMLSelectElement, value: string) {
  await act(async () => { field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })); });
}
async function press(text: string) {
  const button = [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === text);
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

it('opens the latest draft for the selected course file after refresh and reviews it before starting', async () => {
  await render();
  await change(container.querySelector<HTMLSelectElement>('label select')!, '代词');
  expect(container.textContent).toContain('代词已核对');
  expect(container.textContent).not.toContain('待核对语法');
  await act(async () => container.querySelector<HTMLInputElement>('fieldset input')!.click());
  await change(container.querySelector<HTMLSelectElement>('select option[value="fill"]')!.parentElement as HTMLSelectElement, 'fill');
  await press('生成待核对题目');
  expect(requests).toHaveLength(0);
  await press('同意发送并生成');
  expect(requests[0]).toMatchObject({ action: 'generate-knowledge', materialId: '代词', pageIds: ['代词:false'], count: 3, preferences: { kind: 'fill' } });
  expect(onOpen).not.toHaveBeenCalled();
  await act(async () => root.unmount()); root = createRoot(container); await render();
  expect(container.textContent).toContain(question.prompt);
  await press('已核对，练习 1 道');
  expect(requests.slice(1)).toEqual([expect.objectContaining({ action: 'review-knowledge', questionIds: [question.id] }), expect.objectContaining({ action: 'original-load', questionIds: [question.id], readyOnly: true })]);
  expect(onOpen).toHaveBeenCalledWith({ section: 'knowledge', activity: 'practice', scope: 'round' });
});

it('explains guest access and links back to this activity after login', async () => {
  guest = true; await render();
  const link = [...container.querySelectorAll('a')].find(anchor => anchor.textContent?.includes('登录 / 注册'));
  expect(new URL(link!.href).searchParams.get('next')).toContain('activity=ai');
  expect([...container.querySelectorAll('button')].find(button => button.textContent?.includes('生成待核对题目'))?.disabled).toBe(true);
});
