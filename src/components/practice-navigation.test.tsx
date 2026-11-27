// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Workspace } from '@/lib/types';
import type { OriginalQuestion, OriginalSessionState } from '@/lib/question-bank-types';
import type { StudyQuestion } from '@/lib/practice-hub';
import Workbench from './workbench';
const notebookFlush = vi.hoisted(() => vi.fn(async () => true));
const notebookUnavailable = vi.hoisted(() => ({ value: false }));
vi.mock('./use-notebook', () => ({ useNotebookStore: () => ({ data: notebookUnavailable.value ? null : { courseId: 'probability', revision: 1, updatedAt: '2026-09-29', document: { chapters: [], pages: [], inbox: [], trash: [] } }, status: '已保存', error: '', conflict: null, setEditingActive: vi.fn(), update: vi.fn(), flush: notebookFlush, reload: async () => {}, getCurrent: () => ({ revision: 1 }) }) }));
vi.mock('./original-practice-center', () => ({ OriginalRound:({compact,onSource}:{compact?:boolean;onSource?:unknown})=><div data-daily-answer-board={!!compact} data-daily-source-action={!!onSource}/>, OriginalPracticeCenter: ({context,initialQuestion,initialMaterialId,initialScope,selectionOnlyOnEntry,onStart}:{context:string;initialQuestion?:number|string;initialMaterialId?:string;initialScope?:string;selectionOnlyOnEntry?:boolean;onStart?:(scope:string)=>void}) => <div data-original-context={context} data-original-selection-only={!!selectionOnlyOnEntry} data-original-material={initialMaterialId} data-original-scope={initialScope}>直接练原题 {initialQuestion}{selectionOnlyOnEntry && <button type="button" onClick={() => onStart?.('started-scope')}>开始选中的原题练习</button>}</div> }));

let root: Root;
let container: HTMLDivElement;

const workspace: Workspace = {
  courses: [{ id: 'probability', name: '概率论与数理统计' }],
  materials: [],
  versions: [],
};
let currentWorkspace = workspace;

const response = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

const hubResponse = (url: string) => response({courseId:'probability',courseName:'概率论与数理统计',section:new URLSearchParams(url.split('?')[1]).get('section'),day:'2026-10-02',configured:false,materials:[],knowledge:[],catalog:[],records:[],daily:null,dailyCount:0,recommendation:null});

it('opens only the chosen AI practice snapshot and returns to the same history list', async () => {
  const normal = global.fetch;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/practice-hub')) {
      const body = await hubResponse(url).json();
      return response({ ...body, records: [{ id: 'archived-quiz', engine: 'generated', title: '归档题组', at: '2026-10-01T00:00:00.000Z', section: 'knowledge', total: 1, answered: 1, finished: true, versionId: 'v' }] });
    }
    if (url === '/api/practice/history?courseId=probability') {
      const entry = (id: string, prompt: string) => ({ id, version: { id: 'v', number: 1, sections: [] }, createdAt: '2026-10-01T00:00:00.000Z', snapshot: 'saved', questions: [{ id: 'q', kind: 'short', prompt, answer: '当时的参考答案', explanation: '当时的解析', reference: { name: '原资料', page: 1, snippet: '原文' } }], session: null });
      return response({ entries: [entry('archived-quiz', '所选归档题组的题干'), entry('other-quiz', '其他轮次的题干')] });
    }
    return normal(url, init);
  }));
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=knowledge&activity=history');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('.hub-record-list button')).toBeTruthy());
  await act(async () => container.querySelector<HTMLButtonElement>('.hub-record-list button')!.click());
  await vi.waitFor(() => expect(container.textContent).toContain('所选归档题组的题干'));
  expect(container.textContent).not.toContain('其他轮次的题干');
  expect(container.querySelector('.hub-record-list')).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>('.practice-back-button')!.click());
  expect(container.querySelector('.hub-record-list')?.textContent).toContain('归档题组');
});

it.each(['knowledge', 'mistakes'])('merges same-source %s collections and opens their selected questions in practice', async destination => {
  const summary = (id: string, name: string, ordinal: number, sourceMaterialId = 'paper-1') => ({ id, name, ordinal, sourceMaterialId, destination, count: 1, createdAt: '2026-11-21' });
  const question: OriginalQuestion = { id: 'q3', materialId: 'paper-1', number: '3', section: '', kind: 'single', prompt: 'Choose the best answer.', context: 'Read this first.', options: [{ label: 'A', text: 'She has' }], sources: [], topics: [], answer: 'A', answerSource: 'original', explanation: 'Present perfect explanation.', criteria: [], warnings: [], origin: 'original' };
  const collections = [summary('c1', '时态练习.docx', 1), summary('c2', '时态练习.docx（2）', 2), summary('other', '另一份练习.docx', 1, 'paper-2'), summary('other2', '另一份练习.docx（2）', 2, 'paper-2')];
  const merged = { ...summary('c3', '时态练习.docx（3）', 3), count: 2, questions: [question, { ...question, id: 'q4', number: '4', prompt: 'Find the error.' }] };
  const originalFetch = vi.mocked(fetch).getMockImplementation()!;
  const merge = vi.fn((body: { choices?: Record<string, string> }) => body.choices
    ? response({ collection: merged })
    : response({ conflicts: [{ questionId: 'q3', versions: [{ collectionId: 'c1', collectionName: collections[0].name, question }, { collectionId: 'c2', collectionName: collections[1].name, question: { ...question, answer: 'B' } }] }] }));
  const start = vi.fn((_body: unknown) => response({ scope: 'collection-round' }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/practice-collections') return merge(JSON.parse(String(init?.body)));
    if (url.startsWith('/api/practice-collections?')) {
      const params = new URLSearchParams(url.split('?')[1]);
      expect(params.get('destination')).toBe(destination);
      return params.has('id') ? response({ collection: merged }) : response({ collections });
    }
    if (url === '/api/practice' && init?.method === 'POST') return start(JSON.parse(String(init.body)));
    return originalFetch(url, init);
  }));
  const button = (label: string) => [...container.querySelectorAll('button')].find(element => element.textContent?.trim() === label)!;
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${destination}`);
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(button('合并题组')).toBeTruthy());
  await act(async () => button('合并题组').click());
  const checkbox = (name: string) => container.querySelector<HTMLInputElement>(`input[aria-label="选择 ${name}"]`)!;
  await act(async () => checkbox(collections[0].name).click());
  expect(checkbox(collections[2].name).disabled).toBe(true);
  await act(async () => checkbox(collections[1].name).click());
  await act(async () => button('合并所选题组').click());
  expect(merge.mock.calls[0][0]).toMatchObject({ courseId: 'probability', destination, collectionIds: ['c1', 'c2'] });
  expect(button('保存合并题组').disabled).toBe(true);
  await act(async () => container.querySelector<HTMLInputElement>('input[type="radio"][value="c2"]')!.click());
  await act(async () => button('保存合并题组').click());
  expect(merge.mock.calls[1][0].choices).toEqual({ q3: 'c2' });
  expect(container.textContent).toContain(collections[0].name);
  expect(container.textContent).toContain(collections[1].name);
  const mergedRow = [...container.querySelectorAll<HTMLButtonElement>('.hub-file-row')].find(element => element.textContent?.includes(merged.name));
  await act(async () => mergedRow!.click());
  await vi.waitFor(() => expect(container.textContent).toContain('Choose the best answer.'));
  expect(container.textContent).toContain('She has');
  expect(container.textContent).not.toContain('Present perfect explanation.');
  await act(async () => container.querySelectorAll<HTMLInputElement>('.file-practice-card input')[1].click());
  await act(async () => button('开始练习').click());
  expect(start).toHaveBeenCalledWith(expect.objectContaining({ action: 'original-load', collectionId: 'c3', questionIds: ['q3'], mode: 'practice' }));
  expect(new URLSearchParams(window.location.search).get('scope')).toBe('collection-round');
  await act(async () => button('返回题组').click());
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('file');
  expect(new URLSearchParams(window.location.search).get('collection')).toBe('c3');
  await vi.waitFor(() => expect(button('模拟考试')).toBeTruthy());
  await act(async () => button('模拟考试').click());
  expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ collectionId: 'c3', questionIds: ['q3', 'q4'], mode: 'exam' }));
});

it('groups the mistake homepage by material, collapses extra files, and opens material detail instead of a topic search', async () => {
  const originalFetch = vi.mocked(fetch).getMockImplementation()!;
  const question = (id: string, materialId: string): StudyQuestion => ({ key: id, ref: { engine: 'original', questionId: id, materialId }, prompt: id, topic: id, sourceName: `${materialId}.docx`, section: 'knowledge', origin: 'original', available: true, favorite: false, manualWrong: false, mistake: true, consolidated: false, tags: [], note: '' });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => url.startsWith('/api/practice-hub') ? response({ courseId: 'probability', section: 'mistakes', day: '2026-10-13', configured: false, materials: [], knowledge: [], catalog: [question('topic-1', 'm1'), question('topic-2', 'm1'), ...['m2', 'm3', 'm4'].map(id => question(id, id))], records: [], daily: null, dailyCount: 0, withheldMaterials: [] }) : originalFetch(url, init)));
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=mistakes');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('.hub-more-files')).toBeTruthy());
  expect((container.querySelector('.hub-more-files') as HTMLDetailsElement).open).toBe(false);
  expect(container.querySelectorAll('.hub-main-surface .hub-file-row')).toHaveLength(4);
  await act(async () => (container.querySelector('.hub-file-row') as HTMLButtonElement).click());
  await vi.waitFor(() => expect(container.querySelector('.mistake-file-practice')).toBeTruthy());
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('file');
  expect(new URLSearchParams(window.location.search).get('paper')).toBe('m1');
});

it('returns from a saved mistake round to this material’s mistake detail', async () => {
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=mistakes&activity=practice&paper=m1&scope=round&from=file');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('.practice-subpage-nav button')?.textContent).toBe('返回资料错题'));
  await act(async () => (container.querySelector('.practice-subpage-nav button') as HTMLButtonElement).click());
  await vi.waitFor(() => expect(container.querySelector('.mistake-file-practice')).toBeTruthy());
  expect(new URLSearchParams(window.location.search).get('section')).toBe('mistakes');
  expect(new URLSearchParams(window.location.search).get('paper')).toBe('m1');
});

async function renderWorkbench() {
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.textContent).toContain('今天想怎么学习？'));
}

beforeEach(() => {
  currentWorkspace = workspace;
  notebookUnavailable.value = false;
  notebookFlush.mockResolvedValue(true);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView=vi.fn();
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: false, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.startsWith('/api/practice-hub')) return hubResponse(url);
    if (url.startsWith('/api/practice-collections?')) return response({collections: []});
    if (url.startsWith('/api/notebooks/')) return response({ document: { chapters: [], pages: [], inbox: [], trash: [] } });
    if (url.startsWith('/api/question-banks?')) return response({ banks: [], configured: false });
    if (url.startsWith('/api/practice-state')) return response({states:[]});
    if (url.startsWith('/api/workspace')) return response(currentWorkspace);
    if (url.startsWith('/api/materials/')) return response(currentWorkspace.materials.find(material => url.endsWith(material.id)));
    return response({ conversations: [], messages: [] });
  }));
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('opens a knowledge homepage first and enters question selection after choosing a practice tool', async () => {
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=knowledge');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.textContent).toContain('资料与知识点库'));
  expect(container.querySelector('.hub-tools')?.querySelectorAll('button')).toHaveLength(5);
  expect(container.querySelector('.hub-tools')?.textContent).not.toContain('知识点整理');
  expect(container.textContent).toContain('编辑活页笔记');
  expect(container.querySelector('[data-original-context]')).toBeNull();
  expect(vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  const practice = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('专项练习'))!;
  await act(async () => practice.click());
  await vi.waitFor(() => expect(container.querySelector('[data-original-context="knowledge"]')).toBeTruthy());
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('true');
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('practice');
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=knowledge');
  await act(async () => window.dispatchEvent(new PopStateEvent('popstate')));
  await vi.waitFor(() => expect(container.querySelector('[data-original-context]')).toBeNull());
  expect(container.textContent).toContain('资料与知识点库');
});

it('opens the selected original paper beyond the legacy 23-question limit', async () => {
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=papers&paper=word&question=50');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('[data-original-context="paper"]')?.textContent).toContain('50'));
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('false');
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-material')).toBe('word');
});

it.each(['knowledge', 'papers'])('opens generic %s practice at selection without the old bottom entry links', async section => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}&activity=practice`);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('[data-original-context]')).toBeTruthy());
  expect(container.querySelector('.practice-activity .hub-text-action')).toBeNull();
  expect(container.textContent).not.toContain('练习已核对知识点生成的题组');
  expect(container.textContent).not.toContain('打开已有 PDF 作答与原卷批注');
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('true');
});

it.each(['knowledge', 'papers'])('preserves a started %s practice scope in the URL and resumes it after reload', async section => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}&activity=practice`);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('true'));
  await act(async () => (container.querySelector('[data-original-context] button') as HTMLButtonElement).click());
  await vi.waitFor(() => expect(new URLSearchParams(window.location.search).get('scope')).toBe('started-scope'));
  expect(new URLSearchParams(window.location.search).get('section')).toBe(section);
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('practice');
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('false');
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-scope')).toBe('started-scope');

  await act(async () => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-scope')).toBe('started-scope'));
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('false');
});

it.each([
  ['papers', 'paper=source-1', 'source-1', null],
  ['knowledge', 'question=17', null, null],
  ['knowledge', 'scope=archived-scope', null, 'archived-scope'],
])('keeps direct %s practice with %s in answering mode', async (section, params, material, scope) => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}&activity=practice&${params}`);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('[data-original-context]')).toBeTruthy());
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-selection-only')).toBe('false');
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-material')).toBe(material);
  expect(container.querySelector('[data-original-context]')?.getAttribute('data-original-scope')).toBe(scope);
});

it('keeps an existing legacy PDF answering link working after removing its inline entry', async () => {
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=papers&activity=practice&paper=legacy-paper&legacy=1');
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('.exam-workspace')).toBeTruthy());
  expect(container.querySelector('[data-original-context]')).toBeNull();
  expect(new URLSearchParams(window.location.search).get('legacy')).toBe('1');
  expect(new URLSearchParams(window.location.search).get('paper')).toBe('legacy-paper');
});

it('opens the matching archived original snapshot from homepage history', async () => {
  const question: OriginalQuestion = { id: 'archived-question', materialId: 'paper-1', number: '50', section: '选择题', kind: 'single', prompt: '归档轮次中的原题', context: '', options: [{ label: 'A', text: '归档选项' }], sources: [], topics: [], answer: '归档参考答案', answerSource: 'original', explanation: '归档解析', criteria: [], warnings: [], origin: 'original' };
  const session: OriginalSessionState = { roundId: 'archived-round', mode: 'practice', ids: [question.id], index: 0, answers: { [question.id]: 'A' }, results: { [question.id]: { answer: 'A', correct: true, source: 'original' } }, submitted: true, finished: true };
  const normal = global.fetch;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/practice-hub')) return response({ courseId: 'probability', courseName: '概率论与数理统计', section: 'papers', day: '2026-10-02', configured: false, materials: [], knowledge: [], catalog: [], daily: null, dailyCount: 0, recommendation: null, records: [{ id: 'archived-record', engine: 'original', title: '已归档原题轮次', at: '2026-10-01T00:00:00.000Z', section: 'papers', total: 1, answered: 1, finished: true, materialId: 'paper-1' }] });
    if (url === '/api/practice?source=original&courseId=probability') return response({ entries: [
      { id: 'other-record', questions: [{ ...question, id: 'other-question', prompt: '另一个轮次的原题' }], session },
      { id: 'archived-record', questions: [question,{...question,id:'archived-question-2',number:'51',prompt:'同一轮中的第二道原题'}], session:{...session,ids:[question.id,'archived-question-2'],answers:{...session.answers,'archived-question-2':'A'},results:{...session.results,'archived-question-2':{answer:'A',correct:true,source:'original'}}} },
    ] });
    return normal(url, init);
  }));
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=papers');
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('.hub-tools')).toBeTruthy());
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.hub-tools button')].find(button => button.textContent?.includes('套卷记录'))!.click());
  await vi.waitFor(() => expect(container.querySelector('.hub-record-list')).toBeTruthy());
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('history');
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.hub-record-list button')].find(button => button.textContent === '回看快照')!.click());
  await vi.waitFor(()=>expect(container.querySelector('[aria-label="本轮答题结果"]')).toBeTruthy());
  expect(container.querySelector('.practice-result-score dd')?.getAttribute('aria-label')).toBe('100 分，满分 100 分');
  expect(container.querySelector('.practice-result-confetti')).toBeNull();
  expect(container.textContent).not.toContain('重新练习并保留历史');
  await act(async()=>container.querySelector<HTMLButtonElement>('[aria-label="查看正确题，共 2 题"]')!.click());
  expect(container.querySelectorAll('.hub-history-snapshot article')).toHaveLength(2);
  await act(async()=>container.querySelector<HTMLButtonElement>('.practice-back-button')!.click());
  await act(async()=>[...container.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.textContent==='查看全部解析')!.click());
  await vi.waitFor(() => expect(container.querySelector('.hub-history-snapshot')?.textContent).toContain('归档轮次中的原题'));
  expect(container.querySelector('.hub-history-snapshot .original-solution-response')?.textContent).toContain('当时的作答A');
  expect(container.querySelector('.hub-history-snapshot')?.textContent).toContain('归档参考答案');
  expect(container.querySelector('.hub-history-snapshot')?.textContent).not.toContain('另一个轮次的原题');
  const back=container.querySelector<HTMLButtonElement>('.practice-back-button')!;
  expect(back.textContent).toBe('返回看板');
  await act(async()=>back.click());
  expect(container.querySelector('[aria-label="本轮答题结果"]')).toBeTruthy();
  expect(container.querySelector('.practice-back-button')?.textContent).toBe('返回练习记录');
  await act(async()=>container.querySelector<HTMLButtonElement>('.practice-back-button')!.click());
  expect(container.querySelector('.hub-record-list')).toBeTruthy();
  expect(vi.mocked(fetch).mock.calls.filter(([,init])=>init?.method==='POST')).toHaveLength(0);
});

it.each(['knowledge', 'mistakes', 'papers'])('returns from the %s homepage to the practice overview with one back button', async section => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}`);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector(`.hub-${section}`)).toBeTruthy());
  const buttons = container.querySelectorAll<HTMLButtonElement>('.practice-subpage-nav button');
  expect(buttons).toHaveLength(1);
  expect(buttons[0].textContent).toBe('返回练习中心');

  await act(async () => buttons[0].click());

  expect(container.querySelectorAll('.practice-center-options button')).toHaveLength(3);
  expect(container.querySelector('.practice-subpage-nav')).toBeNull();
  expect(window.location.search).toBe('?course=probability&view=practice');
});

it.each([
  ['knowledge', '知识点巩固'],
  ['mistakes', '错题复盘'],
  ['papers', '套卷练习'],
])('returns a direct %s activity link to its homepage and clears exercise parameters', async (section, title) => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}&activity=favorites&paper=source-1&question=17&scope=round-1&task=daily-1&version=version-1&set=set-1&page=page-1&legacy=1&variant=1`);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('.practice-activity')).toBeTruthy());
  const buttons = container.querySelectorAll<HTMLButtonElement>('.practice-subpage-nav button');
  expect(buttons).toHaveLength(1);
  expect(buttons[0].textContent).toBe(`返回${title}`);

  await act(async () => buttons[0].click());

  await vi.waitFor(() => expect(container.querySelector('.practice-hub')).toBeTruthy());
  expect(container.querySelector(`.practice-hub.hub-${section}`)).toBeTruthy();
  expect(container.querySelector('.practice-activity')).toBeNull();
  expect(window.location.search).toBe(`?course=probability&view=practice&section=${section}`);
  expect(container.querySelector('.practice-subpage-nav button')?.textContent).toBe('返回练习中心');
});

it('restores the activity and its parent homepage when navigating back and forward after returning', async () => {
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=knowledge');
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('.hub-tools')).toBeTruthy());
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.hub-tools button')].find(button => button.textContent?.includes('收藏题目'))!.click());
  const activityUrl = window.location.search;
  expect(new URLSearchParams(activityUrl).get('activity')).toBe('favorites');
  await act(async () => (container.querySelector('.practice-subpage-nav button') as HTMLButtonElement).click());
  expect(window.location.search).toBe('?course=probability&view=practice&section=knowledge');

  await act(async () => window.history.back());
  await vi.waitFor(() => expect(container.querySelector('.practice-activity')).toBeTruthy());
  expect(window.location.search).toBe(activityUrl);
  expect(container.querySelector('.practice-subpage-nav button')?.textContent).toBe('返回知识点巩固');

  await act(async () => window.history.forward());
  await vi.waitFor(() => expect(container.querySelector('.practice-hub.hub-knowledge')).toBeTruthy());
  expect(window.location.search).toBe('?course=probability&view=practice&section=knowledge');
  expect(container.querySelector('.practice-subpage-nav button')?.textContent).toBe('返回练习中心');
});

it('keeps the activity and its URL when saving fails before returning, then allows retry', async () => {
  const activityUrl = '?course=probability&view=practice&section=papers&activity=favorites&scope=round-1';
  window.history.replaceState(null, '', `/${activityUrl}`);
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('.practice-activity')).toBeTruthy());
  notebookFlush.mockResolvedValueOnce(false);

  await act(async () => (container.querySelector('.practice-subpage-nav button') as HTMLButtonElement).click());

  expect(notebookFlush).toHaveBeenCalledWith();
  expect(window.location.search).toBe(activityUrl);
  expect(container.querySelector('.practice-activity')).toBeTruthy();
  expect(container.textContent).toContain('笔记尚未保存，请重试保存后再离开。');
  await act(async () => (container.querySelector('.practice-subpage-nav button') as HTMLButtonElement).click());
  await vi.waitFor(() => expect(container.querySelector('.practice-hub.hub-papers')).toBeTruthy());
  expect(window.location.search).toBe('?course=probability&view=practice&section=papers');
});

it('continues a generated daily round through its original daily task instead of an ordinary scope', async () => {
  const normal=global.fetch;
  vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>url.startsWith('/api/practice-daily')?response({id:'daily-task',courseId:'probability',section:'knowledge',day:'2026-10-02',createdAt:'2026-10-02',groups:[]}):url.startsWith('/api/practice-hub')?response({courseId:'probability',courseName:'概率论与数理统计',section:'knowledge',day:'2026-10-02',configured:false,materials:[],knowledge:[],catalog:[],daily:null,dailyCount:0,recommendation:null,records:[{id:'daily-scope',engine:'generated',title:'每日题组',at:'2026-10-02',section:'knowledge',total:5,answered:1,finished:false,versionId:'v',taskId:'daily-task'}]}):normal(url,init));
  window.history.replaceState(null,'','/?course=probability&view=practice&section=knowledge');
  await act(async()=>root.render(<Workbench/>));
  await vi.waitFor(()=>expect(container.textContent).toContain('每日题组'));
  await act(async()=>[...container.querySelectorAll('button')].find(button=>button.textContent?.includes('接着练习'))!.click());
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('daily');
  expect(new URLSearchParams(window.location.search).get('task')).toBe('daily-task');
});

it('opens a structured daily round with the shared answer board and source actions',async()=>{
  const group={id:'daily-original',engine:'original',refs:[],title:'每日原题',context:'knowledge'};
  const task={id:'daily-task',courseId:'probability',section:'knowledge',day:'2026-10-02',createdAt:'2026-10-02',groups:[group]};
  const normal=global.fetch;
  vi.stubGlobal('fetch',async(url:string,init?:RequestInit)=>{
    if(!url.startsWith('/api/practice-daily'))return normal(url,init);
    return response(init?.method==='POST'?{task,group,data:{scope:'scope',session:{roundId:'existing'}}}:task);
  });
  window.history.replaceState(null,'','/?course=probability&view=practice&section=knowledge&activity=daily&task=daily-task');
  await act(async()=>root.render(<Workbench/>));
  await vi.waitFor(()=>expect(container.textContent).toContain('每日原题'));
  await act(async()=>[...container.querySelectorAll('button')].find(button=>button.textContent?.includes('开始这组'))!.click());
  expect(container.querySelector('[data-daily-answer-board=true][data-daily-source-action=true]')).not.toBeNull();
});

it('opens a section while an untouched notebook is still loading', async () => {
  notebookUnavailable.value = true;
  notebookFlush.mockResolvedValue(false);
  window.history.replaceState(null, '', '/?course=probability&view=practice');
  await act(async () => root.render(<Workbench />));
  await vi.waitFor(() => expect(container.querySelector('.practice-cover-knowledge')).toBeTruthy());
  await act(async () => (container.querySelector('.practice-cover-knowledge') as HTMLButtonElement).click());
  await vi.waitFor(() => expect(container.querySelector('.practice-hub.hub-knowledge')).toBeTruthy());
  expect(notebookFlush).not.toHaveBeenCalled();
  expect(container.textContent).not.toContain('笔记尚未保存');
});

it.each([
  ['knowledge', ['专项练习', 'AI 出题', '收藏题目', '本板块错题', '练习记录']],
  ['mistakes', ['错题整理', '到期重练', 'AI 专项变式', '收藏题目', '复盘笔记', '重练任务记录']],
  ['papers', ['同类题加练', '收藏题目', '套卷错题', '套卷记录']],
])('keeps all %s entry points visible ahead of the source shelf', async (section, labels) => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}`);
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('.hub-tools')).toBeTruthy());
  const nav = container.querySelector('.hub-tools')!;
  expect([...nav.querySelectorAll('button strong')].map(el => el.textContent)).toEqual(labels);
  expect(nav.compareDocumentPosition(container.querySelector('.hub-layout')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('opens mistake organization without creating an empty daily task', async () => {
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=mistakes');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('.hub-tools')).toBeTruthy());
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>('.hub-tools button')].find(button => button.textContent?.includes('到期重练'))!.click());
  expect(new URLSearchParams(window.location.search).get('activity')).toBe('organize');
  expect(vi.mocked(fetch).mock.calls.some(([url, init]) => url === '/api/practice-daily' && init?.method === 'POST')).toBe(false);
});

it('finds an older paper by year before showing its real file entry', async () => {
  const normal = vi.mocked(fetch).getMockImplementation()!;
  const papers = ['2019', '2021', '2024', '2025'].map(year => ({ id: year, name: `语文真题 ${year}.pdf`, year, chapter: '历年套卷', status: 'ready', available: true, questions: 23, answered: 0, finished: false, stale: false, paper: true }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/practice-hub')) return response({ ...await hubResponse(url).json(), materials: papers });
    return normal(url, init);
  }));
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=papers');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('[aria-label="搜索试卷书架"]')).toBeTruthy());
  const search = container.querySelector<HTMLInputElement>('[aria-label="搜索试卷书架"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '2019');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const rows = [...container.querySelectorAll<HTMLButtonElement>('.hub-main-surface .hub-file-row')];
  expect(rows).toHaveLength(1);
  await act(async () => rows[0].click());
  expect(new URLSearchParams(window.location.search).get('paper')).toBe('2019');
});

it('filters saved questions by their exact source file and clears filters', async () => {
  const question = (key: string, materialId: string, prompt: string): StudyQuestion => ({
    key, ref: { engine: 'original', materialId, questionId: key }, prompt, topic: '词汇辨析', sourceName: '同名练习.docx',
    section: 'knowledge', origin: 'original', available: true, favorite: true, manualWrong: false, mistake: false, consolidated: false, tags: [], note: '',
  });
  const normal = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/practice-hub')) return response({ ...await hubResponse(url).json(), catalog: [
      question('q1', 'm1', '第一份的题'), question('q2', 'm2', '第二份的题'),
    ] });
    return normal(url, init);
  }));
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=knowledge&activity=favorites');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('[aria-label="按资料筛选题目"]')).toBeTruthy());
  const select = container.querySelector<HTMLSelectElement>('[aria-label="按资料筛选题目"]')!;
  expect(select.options).toHaveLength(3);
  await act(async () => { select.value = select.options[2].value; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(container.querySelector('.hub-question-list')?.textContent).toContain('第二份的题');
  expect(container.querySelector('.hub-question-list')?.textContent).not.toContain('第一份的题');
  await act(async () => [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === '清除筛选')!.click());
  expect(container.querySelectorAll('.hub-question-list>article')).toHaveLength(2);
});

it.each([
  ['knowledge', '专项练习', 'practice', '[data-original-selection-only="true"]'],
  ['knowledge', 'AI 出题', 'ai', '.hub-activity-intro'],
  ['knowledge', '收藏题目', 'favorites', '.hub-activity-intro'],
  ['knowledge', '本板块错题', 'mistakes', '.hub-activity-intro'],
  ['knowledge', '练习记录', 'history', '.hub-activity-intro'],
  ['mistakes', '错题整理', 'organize', '.hub-activity-intro'],
  ['mistakes', '到期重练', 'organize', '.hub-activity-intro'],
  ['mistakes', 'AI 专项变式', 'variants', '.hub-variant-workspace'],
  ['mistakes', '收藏题目', 'favorites', '.hub-activity-intro'],
  ['mistakes', '复盘笔记', 'notes', '.hub-activity-intro'],
  ['mistakes', '重练任务记录', 'history', '.hub-activity-intro'],
  ['papers', '同类题加练', 'variants', '.hub-variant-workspace'],
  ['papers', '收藏题目', 'favorites', '.hub-activity-intro'],
  ['papers', '套卷错题', 'mistakes', '.hub-activity-intro'],
  ['papers', '套卷记录', 'history', '.hub-activity-intro'],
])('opens the %s shortcut %s into its working activity', async (section, label, activity, content) => {
  window.history.replaceState(null, '', `/?course=probability&view=practice&section=${section}`);
  await act(async () => root.render(<Workbench/>));
  const shortcut = () => [...container.querySelectorAll<HTMLButtonElement>('.hub-tools button')].find(button => button.querySelector('strong')?.textContent === label);
  await vi.waitFor(() => expect(shortcut()).toBeTruthy());
  await act(async () => shortcut()!.click());
  const location = new URLSearchParams(window.location.search);
  expect(location.get('section')).toBe(section);
  expect(location.get('activity')).toBe(activity);
  await vi.waitFor(() => expect(container.querySelector(`.practice-activity ${content}`)).toBeTruthy());
});

it('surfaces the saved note with its question without opening the editor', async () => {
  const saved: StudyQuestion = {
    key: 'q', ref: { engine: 'original', questionId: 'q', materialId: 'm' }, prompt: '这道题的题干',
    topic: '词汇辨析', sourceName: '练习.docx', section: 'knowledge', origin: 'original', available: true, favorite: false,
    manualWrong: false, mistake: false, consolidated: false, tags: ['语境'], note: '先检查上下文，再判断词义。',
  };
  const normal = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => url.startsWith('/api/practice-hub')
    ? response({ ...await hubResponse(url).json(), catalog: [saved] }) : normal(url, init)));
  window.history.replaceState(null, '', '/?course=probability&view=practice&section=mistakes&activity=notes');
  await act(async () => root.render(<Workbench/>));
  await vi.waitFor(() => expect(container.querySelector('.hub-note-preview')?.textContent).toBe(saved.note));
  expect(container.querySelector('.hub-question-list h3')?.textContent).toBe(saved.prompt);
});
