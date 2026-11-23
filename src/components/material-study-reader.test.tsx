// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MaterialStudyReader } from './material-study-reader';
import type { Material, Reference } from '@/lib/types';
import { studyPresets, studyQuestionBody, type StudyPreset, type MaterialAnnotation, type MaterialStudyTask } from '@/lib/material-study';
import { parseOriginalQuestions } from '@/lib/question-bank';
import type { NotebookStore } from './use-notebook';
import type { PreviewAnnotationProps } from './preview-annotations';

let previewAnnotations: PreviewAnnotationProps;
vi.mock('./original-file-preview', () => ({ OriginalFilePreview: ({ studyAnnotations }: { studyAnnotations: PreviewAnnotationProps }) => {previewAnnotations=studyAnnotations;return <div>
  <button onClick={() => studyAnnotations.onPick?.({ kind: 'text', quote: '汇率', prefix: '', suffix: '', rects: [], displayPage: 1 })}>选择原文文字</button>
</div>; } }));

const material: Material = { id: 'm', courseId: 'c', name: '包含名词与定义的资料.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 1, fixture: null, chapter: '章节', status: 'ready', excluded: false, origin: 'upload', createdAt: '' };
const second: Material = { ...material, id: 'second', name: '另一个文件的对比材料.docx' };
const reference: Reference = { materialId: 'm', name: material.name, page: 2, location: 'paragraph', sourceHash: 'source', snippet: '汇率' };
const annotation = (id = 'a', from = material): MaterialAnnotation => ({ id, materialId: from.id, courseId: 'c', name: from.name, sourceHash: 'source', extractionHash: 'extraction', anchor: { kind: 'text', quote: '汇率', prefix: '', suffix: '', rects: [], displayPage: 1 }, refs: [{ ...reference, materialId: from.id, name: from.name }], instruction: '请整理这些名词的解释', confirmedText: true, revision: 1, createdAt: '2026-10-04T00:00:00Z', updatedAt: '' });
const study = (overrides: Partial<MaterialStudyTask> = {}): MaterialStudyTask => ({ id: 'task', courseId: 'c', revision: 1, mode: 'annotations', materialIds: ['m'], annotationIds: ['a'], preset: 'notes', state: 'ready', done: 1, total: 1, sections: [{ id: 'section', title: '概念整理', body: '原文已有解释', refs: [reference], review: 'pending', generation: { provider: 'DeepSeek', model: 'deepseek-chat', draftId: 'task', contentOrigin: 'source' } }], warnings: [], error: '', createdAt: '2026-10-04T00:00:00Z', updatedAt: '', ...overrides });
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let root: Root, container: HTMLDivElement, annotations: MaterialAnnotation[], tasks: MaterialStudyTask[], calls: Record<string, unknown>[], withheld: string[], configured: boolean, failedAction: string, notebook: NotebookStore;
let recognizedText:string,recognizedConfidence:number,recognitionResponse:Promise<Response>|undefined;
const onExtract = vi.fn();
const onNotebook = vi.fn(), onReference = vi.fn(), onPractice = vi.fn(), onReload = vi.fn(async () => {});
const button = (label: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === label)!;
const click = async (label: string) => { expect(button(label), `button ${label}`).toBeTruthy(); await act(async () => button(label).click()); };
const byLabel = <T extends Element = HTMLInputElement>(label: string) => document.querySelector(`[aria-label="${label}"]`) as T;
async function changeSelect(label: string, value: string) { await act(async () => { const input = byLabel<HTMLSelectElement>(label); input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); }); }
async function edit(label: string, value: string) { await act(async () => { const input = byLabel<HTMLInputElement | HTMLTextAreaElement>(label); Object.getOwnPropertyDescriptor(input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }); }
async function render(from=material,loginProps:{aiLoginRequired?:boolean;onLogin?:()=>Promise<void>}={}) { await act(async () => root.render(<MaterialStudyReader {...loginProps} courseId="c" material={from} materials={[material, second]} notebook={notebook} onNotebook={onNotebook} onReference={onReference} onPractice={onPractice} onExtract={onExtract} onReload={onReload}/>)); }
async function openAnnotations() { await act(async () => container.querySelector<HTMLButtonElement>('.material-study-toolbar [aria-label="学习整理"]')!.click()); }
async function selectAnnotation(index = 1) { await act(async () => byLabel(`选择批注 ${index}`).dispatchEvent(new MouseEvent('click', { bubbles: true }))); }
async function openResult(index=0) { await act(async () => document.querySelectorAll<HTMLButtonElement>('.study-result-link')[index].click()); }
async function openDrafts() { await openAnnotations(); await openResult(); }
async function editDraft(index=1) { await act(async()=>byLabel<HTMLButtonElement>(`编辑草稿 ${index}`)!.click()); }
const generationCalls = () => calls.filter(call => String(call.action).startsWith('study-'));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1100);
  localStorage.clear(); annotations = [annotation(), annotation('b')]; tasks = []; calls = []; withheld = []; configured = true; failedAction = '';
  recognizedText='区域名词';recognizedConfidence=98;recognitionResponse=undefined;
  onNotebook.mockClear(); onReference.mockClear(); onPractice.mockClear(); onReload.mockClear();
  const data = { courseId: 'c', revision: 5, updatedAt: '', document: { chapters: [{ id: 'chapter', title: '已有章节' }], pages: [{ id: 'page', title: '个人页面' }], inbox: [], trash: [] } };
  notebook = { data, flush: vi.fn(async () => true), getCurrent: vi.fn(() => data), reload: vi.fn(async () => {}) } as unknown as NotebookStore;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!init?.method || init.method === 'GET') {
      if (url.includes('/annotations')) return response({ annotations, sourceHash: 'source' });
      if (url.startsWith('/api/practice-hub')) return response({ configured, withheldMaterials: withheld, records: [] });
      if (url.startsWith('/api/generation')) return response({ tasks, configured });
      return response({ banks: [], configured, imports: [material, second].map(item => ({ materialId: item.id, state: 'ready' })) });
    }
    const body = JSON.parse(init.body as string); calls.push(body);
    if (body.action === failedAction || `${body.action}:${body.preset}` === failedAction) return response({ error: '请求失败，草稿已保留' }, 500);
    if (body.action === 'recognize') return recognitionResponse??response({text:recognizedText,confidence:recognizedConfidence});
    if (url.includes('/annotations')) { const saved = { ...annotation('saved'), anchor: body.anchor, instruction: body.instruction, destination:body.destination,supplementAnswers:body.supplementAnswers,confirmedText: body.confirmedText }; annotations.push(saved); return response({ annotation: saved }); }
    if (body.action === 'study-organize') { const next = study({ id:`task-${body.preset}`, annotationIds: body.annotationIds, materialIds: body.materialIds, preset: body.preset }); tasks = [next,...tasks.filter(item=>item.id!==next.id)]; return response({ task: next }); }
    if (body.action === 'study-edit') { const current = tasks.find(item => item.id === body.taskId)!; const next = { ...current, revision: current.revision + 1, sections: current.sections.map(section => { const changed = body.edits?.find((item: { id: string }) => item.id === section.id); return { ...section, ...changed, question:section.question?{...section.question,...changed?.question}:undefined, review: body.approveIds?.includes(section.id) ? 'approved' : changed ? 'pending' : section.review }; }) } as MaterialStudyTask; tasks = [next]; return response({ task: next }); }
    if (body.action === 'study-undo-collection') {
      const current=tasks.find(item=>item.id===body.taskId)!;
      const next={...current,revision:current.revision+1,undoCollection:undefined,sections:current.sections.map(section=>current.undoCollection?.sectionIds.includes(section.id)?{...section,review:'pending' as const,practice:undefined,adopted:undefined}:section)};
      tasks=[next]; return response({task:next});
    }
    if (body.action === 'study-adopt') { const current=tasks.find(item=>item.id===body.taskId)!; const next = { ...current, revision: current.revision + 1, sections: current.sections.map(section => !body.chosenIds.includes(section.id)?section:({ ...section, review: 'adopted' as const, ...(section.question?{practice:{materialId:section.question.materialId,questionId:section.question.id}}:{adopted: [{ pageId: 'page', pageTitle: '个人页面', chapterTitle: '已有章节' }]}) })) }; tasks = [next,...tasks.filter(item=>item.id!==next.id)]; return response({ task: next }); }
    return response({});
  }));
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });
it('offers AI supplementation for an answered question and shows login only after opting in',async()=>{
  const quote='1. My sister ____ to school by bike every day.\nA. go\nB. goes';
  const [question]=parseOriginalQuestions(material,[{page:1,text:quote+'\n答案：B'}]);
  const fetchMock=vi.mocked(fetch),respond=fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url,init)=>String(url).startsWith('/api/question-banks')?Promise.resolve(response({banks:[{materialId:material.id,questions:[question]}],imports:[]})):respond(url,init));
  await render(material,{aiLoginRequired:true,onLogin:vi.fn(async()=>{})});
  await act(async()=>previewAnnotations.onPick?.({kind:'region',quote,prefix:'',suffix:'',rects:[],displayPage:1}));
  const settings=byLabel<HTMLFieldSetElement>('批注收录去向');
  const checkbox=settings.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(checkbox.disabled).toBe(false);
  expect(button('去登录')).toBeUndefined();
  await act(async()=>checkbox.click());
  expect(button('去登录')).toBeTruthy();
  expect(button('保存批注').disabled).toBe(true);
});

it.each([true,false])('only prompts for login after choosing AI supplementation (login required: %s)',async aiLoginRequired=>{
  const onLogin=vi.fn(async()=>{});
  await render(material,{aiLoginRequired,onLogin});
  await act(async()=>previewAnnotations.onPick?.({kind:'region',quote:'1. If it rains, we ____ home.\nA. stay\nB. stayed',prefix:'',suffix:'',rects:[],displayPage:1}));
  const checkbox=document.querySelector<HTMLInputElement>('[aria-label="批注收录去向"] input[type="checkbox"]')!;
  expect(button('去登录')).toBeUndefined();
  await act(async()=>checkbox.click());
  expect(!!button('去登录')).toBe(aiLoginRequired);
  expect(button('保存批注').disabled).toBe(aiLoginRequired);
  if(aiLoginRequired){await click('去登录');expect(onLogin).toHaveBeenCalledOnce();}
  await act(async()=>checkbox.click());
  expect(button('去登录')).toBeUndefined();
  expect(button('保存批注').disabled).toBe(false);
  await click('保存批注');
  expect(calls.at(-1)).toMatchObject({supplementAnswers:false});
});

it('keeps a background session error out of the composer until AI is selected',async()=>{
  const fetchMock=vi.mocked(fetch),respond=fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation((url,init)=>String(url).startsWith('/api/question-banks')?Promise.resolve(response({error:'请先登录你的学习空间。'},401)):respond(url,init));
  await render(material,{onLogin:vi.fn(async()=>{})});
  await act(async()=>previewAnnotations.onPick?.({kind:'region',quote:'1. If it rains, we ____ home.\nA. stay\nB. stayed',prefix:'',suffix:'',rects:[],displayPage:1}));
  expect(container.textContent).not.toContain('请先登录你的学习空间。');
  expect(button('去登录')).toBeUndefined();
  await act(async()=>document.querySelector<HTMLInputElement>('[aria-label="批注收录去向"] input[type="checkbox"]')!.click());
  expect(button('去登录')).toBeTruthy();
});

it('saves the selected destination and optional AI setting for a question without answers',async()=>{
  await render();
  await act(async()=>previewAnnotations.onPick?.({
    kind:'region',quote:'5. If it is sunny tomorrow, we ____ a picnic.\nA. had\nB. will have\nC. have had',
    prefix:'',suffix:'',rects:[{x:.1,y:.1,width:.2,height:.2}],displayPage:1,
  }));
  await openAnnotations();
  const settings=byLabel<HTMLFieldSetElement>('批注收录去向');
  const options=[...settings.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
  expect(options.map(option=>option.value)).toEqual(['notebook','practice','mistakes']);
  expect(options.every(option=>!option.disabled)).toBe(true);
  const supplement=settings.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(supplement.checked).toBe(false);
  await act(async()=>options[2].click());
  await act(async()=>supplement.click());
  await click('保存批注');
  expect(calls.at(-1)).toMatchObject({destination:'mistakes',supplementAnswers:true});
  expect(generationCalls()).toEqual([]);
  await act(async()=>byLabel<HTMLButtonElement>('编辑原文批注 3').click());
  const savedForm=byLabel<HTMLFieldSetElement>('批注收录去向');
  expect(savedForm.querySelector<HTMLInputElement>('input[value="mistakes"]')?.checked).toBe(true);
  expect(savedForm.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked).toBe(true);
});

it.each(['notebook','mistakes','papers'])('offers four real destinations and saves the selected %s destination before review',async destination=>{
  const question=parseOriginalQuestions({id:'m',name:material.name},[{page:1,text:'名词解释\n1.汇率'}])[0];
  tasks=[study({mode:'material',annotationIds:[],sections:[{id:'q',title:'汇率',body:studyQuestionBody(question),refs:[reference],destination:'practice',question,review:'approved'}]})];
  await render();await openDrafts();const select=byLabel<HTMLSelectElement>('草稿 1 收录去向');expect(select).toBeTruthy();
  expect([...select.options].map(option=>option.textContent)).toEqual(['活页笔记','知识点巩固','错题复盘','套卷练习']);
  expect(select.value).toBe('practice');await changeSelect('草稿 1 收录去向',destination);expect(generationCalls()).toEqual([]);expect(document.querySelector('.study-draft-meta small')?.textContent).toBe('待收录');
  await click('保存草稿');expect(generationCalls().at(-1)?.edits).toEqual([expect.objectContaining({id:'q',destination})]);
  expect(tasks[0].sections[0].review).toBe('pending');
});
it('lets readers switch between the original and AI answers in a question draft',async()=>{
  const [original]=parseOriginalQuestions(material,[{page:1,text:'名词解释\n1.汇率\n答案：原文定义'}]);
  const question={...original,aiAlternative:{answer:'另一份参考解答',explanation:'AI 解析内容'}};
  tasks=[study({sections:[{id:'question',title:'汇率',body:studyQuestionBody(question),refs:[reference],question,review:'pending'}]})];
  await render();await openDrafts();
  expect(button('原文答案').getAttribute('aria-pressed')).toBe('true');
  expect(container.textContent).toContain('原文定义');
  expect(container.textContent).not.toContain('另一份参考解答');
  await click('AI 参考答案');
  expect(container.textContent).toContain('另一份参考解答');
  expect(container.textContent).toContain('AI 解析内容');
  expect(container.textContent).not.toContain('原文定义');
  await click('原文答案');
  expect(container.textContent).toContain('原文定义');
  expect(generationCalls()).toEqual([]);
});

it('enables practice destinations only for question drafts',async()=>{
  tasks=[study({mode:'material',annotationIds:[]})];await render();await openDrafts();let select=byLabel<HTMLSelectElement>('草稿 1 收录去向');expect(select).toBeTruthy();
  expect(select.value).toBe('notebook');expect([...select.options].filter(option=>option.disabled).map(option=>option.value)).toEqual(['practice','mistakes','papers']);
  expect(generationCalls()).toEqual([]);
});
it('restores a personal destination from the draft cache without sending a request',async()=>{
  const question=parseOriginalQuestions({id:'m',name:material.name},[{page:1,text:'名词解释\n1.汇率'}])[0];
  tasks=[study({sections:[{id:'q',title:'汇率',body:studyQuestionBody(question),refs:[reference],destination:'practice',question,review:'approved'}]})];
  localStorage.setItem('lms.study.draft:task',JSON.stringify({q:{title:'汇率',body:studyQuestionBody(question),destination:'papers'}}));
  await render();await openDrafts();expect(document.querySelector('.annotation-instruction strong')?.textContent).toBe('套卷练习');
  expect(button('收录所选').disabled).toBe(false);expect(generationCalls()).toEqual([]);
});
it('directs an unrecognized document to text extraction and an unprepared paper to its own review', async () => {
  await render({ ...material, status: 'stored' });
  await click('先识别文字');
  expect(onExtract).toHaveBeenCalledOnce();
  await render({ ...material, chapter: '历年套卷' });
  await click('读取原题');
  expect(onPractice).toHaveBeenCalledWith('m', 'papers', 'organize');
});

it.each([false,true])('collects from the annotation list without opening a draft (existing result: %s)',async existing=>{
  const quote='1. My sister ____ to school by bike every day.\nA. go\nB. goes';
  const [question]=parseOriginalQuestions(material,[{page:1,text:quote}]);
  annotations=[{...annotation(),anchor:{...annotation().anchor,quote},destination:'practice'}];
  const ready=study({annotationDestination:'practice',sections:[{...study().sections[0],question,destination:'practice'}]});
  if(existing)tasks=[ready];
  const fetchMock=vi.mocked(fetch),respond=fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async(url,init)=>{
    const body=init?.body?JSON.parse(init.body as string):null;
    if(body?.action!=='study-organize')return respond(url,init);
    calls.push(body);tasks=[ready];return response({task:ready});
  });
  await render();await openAnnotations();await selectAnnotation();
  await click('收录所选批注');
  expect(generationCalls().map(call=>call.action)).toEqual(existing?['study-adopt']:['study-organize','study-adopt']);
  expect(generationCalls().at(-1)).toMatchObject({action:'study-adopt',autoReview:true,chosenIds:['section']});
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(button('返回批注列表')).toBeUndefined();
  expect(button('核对整理草稿')).toBeUndefined();
  expect(document.querySelector('.study-annotation')?.textContent).toContain('已收录');
});
it('waits for a queued annotation result and keeps an AI review issue in the list',async()=>{
  const quote='1. My sister ____ to school by bike every day.\nA. go\nB. goes';
  const [question]=parseOriginalQuestions(material,[{page:1,text:quote}]);
  annotations=[{...annotation(),anchor:{...annotation().anchor,quote},destination:'practice'}];
  const ready=study({annotationDestination:'practice',sections:[{...study().sections[0],destination:'practice',question}]});
  const fetchMock=vi.mocked(fetch),respond=fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async(url,init)=>{
    if(String(url).includes('action=study-task'))return response({task:ready});
    const body=init?.body?JSON.parse(init.body as string):null;
    if(body?.action==='study-organize'){
      calls.push(body);tasks=[{...ready,state:'queued',sections:[]}];return response({task:tasks[0]});
    }
    if(body?.action==='study-adopt'){
      calls.push(body);tasks=[{...ready,sections:ready.sections.map(section=>({...section,reviewIssue:'参考答案需要核对。'}))}];return response({task:tasks[0]});
    }
    return respond(url,init);
  });
  await render();await openAnnotations();await selectAnnotation();
  await click('收录所选批注');
  expect(generationCalls().map(call=>call.action)).toEqual(['study-organize']);
  expect(button('正在收录…').disabled).toBe(true);
  await act(async()=>new Promise(resolve=>setTimeout(resolve,1050)));
  expect(generationCalls().map(call=>call.action)).toEqual(['study-organize','study-adopt']);
  expect(document.querySelector('.study-annotation')?.textContent).toContain('需要处理');
  expect(container.textContent).toContain('部分内容暂未收录');
  await openResult();
  expect(container.textContent).toContain('参考答案需要核对。');
});
it('distinguishes editing the source from viewing results and shows the effective collection destination',async()=>{
  const [question]=parseOriginalQuestions(material,[{page:1,text:'名词解释\n1.汇率'}]);
  annotations=[{...annotation(),destination:'practice'}];
  tasks=[study({sections:[{...study().sections[0],question,destination:'mistakes'}]})];
  await render();await openAnnotations();
  const card=document.querySelector('.study-annotation')!;
  expect(byLabel('编辑原文批注 1')).toBeTruthy();
  expect(card.querySelector('.annotation-instruction strong')?.textContent).toBe('错题复盘');
  expect(card.querySelector('.study-result-link strong')?.textContent).toBe('查看整理结果');
  await openResult();
  expect(byLabel('草稿 1 收录去向')).toBeNull();
  expect(card.querySelector('.study-result-summary')).toBeNull();
  await click('收录所选');
  expect(tasks[0].sections[0]).toMatchObject({destination:'mistakes',review:'adopted'});
});
it('expands a result within its original annotation without leaving the list', async () => {
  annotations = [annotation()];
  tasks = [study()];
  await render();
  await act(async () => container.querySelector<HTMLButtonElement>('.material-study-toolbar [aria-label="学习整理"]')?.click());
  expect(byLabel('学习整理')?.textContent).toBe('学习整理 1');
  expect(document.querySelector('[role="tablist"]')).toBeNull();
  const card = document.querySelector('.study-annotation')!;
  expect(card.textContent).toContain('待收录');
  await openResult();
  expect(card.querySelector('.study-draft-title')?.textContent).toBe('概念整理');
  expect(card.querySelector('.study-result-link')?.getAttribute('aria-expanded')).toBe('true');
  expect(button('返回批注列表')).toBeUndefined();
  await openResult();
  expect(card.querySelector('.study-draft-title')).toBeNull();
  expect(document.querySelectorAll('.study-annotation')).toHaveLength(1);
});
it('shows batch results and whole-file results as entries with the original sources available', async () => {
  tasks = [study({annotationIds:['a','b']}),study({id:'whole-file',mode:'material',annotationIds:[],state:'queued',sections:[]})];
  await render(); await openAnnotations();
  expect(byLabel('学习整理').textContent).toBe('学习整理 2');
  const rows = [...document.querySelectorAll('.study-result-entry')];
  expect(rows.map(row=>row.querySelector('strong')?.textContent)).toEqual(['题组 · 2 条批注','整份资料整理']);
  expect(rows[1].textContent).toContain('整理中');
  expect(rows[0].querySelectorAll('details .study-annotation')).toHaveLength(2);
  await openResult();
  await click('查看批注 2');
  expect(onReference).toHaveBeenCalledOnce();
  expect(document.querySelector('.material-annotation-editor')).toBeTruthy();
});
it('offers to undo the last collection from the original draft',async()=>{
  const next=study({undoCollection:{sectionIds:['section'],notebook:false}});
  next.sections[0].review='adopted';
  tasks=[next]; await render(); await openDrafts();
  await click('撤销收录');
  expect(generationCalls().at(-1)).toMatchObject({action:'study-undo-collection',taskId:'task',revision:1});
  expect(document.querySelector('.study-result-link small')?.textContent).toBe('待收录');
  expect(button('撤销收录')).toBeUndefined();
});
it('filters the outer list by destination before opening a result',async()=>{
  const [question]=parseOriginalQuestions(material,[{page:1,text:'名词解释\n1.汇率'}]);
  annotations=[{...annotation(),destination:'notebook'},{...annotation('b'),destination:'mistakes'}];
  const draft=study({sections:[
    {...study().sections[0],title:'活页内容'},
    {...study().sections[0],id:'practice',title:'巩固题',question,destination:'practice'},
  ]});
  const other=study({id:'mistakes-task',annotationIds:['b'],sections:[
    {...study().sections[0],id:'mistake',title:'复盘题',question,destination:'mistakes'},
  ]});
  tasks=[draft,other];await render();await openAnnotations();await selectAnnotation();
  const categories=[...document.querySelectorAll<HTMLButtonElement>('.study-review-category')];
  expect(categories.map(button=>button.textContent)).toEqual(['活页笔记1','知识点巩固1','错题复盘1']);
  expect(document.querySelector('.material-review-body')?.contains(categories[0])).toBe(false);
  await act(async()=>categories[2].click());
  expect(document.querySelectorAll('.study-annotation')).toHaveLength(1);
  expect(byLabel('选择批注 1')).toBeNull();
  expect(button('收录所选批注').disabled).toBe(true);
  await openResult();
  expect(document.querySelector('.study-draft-title')?.textContent).toBe('复盘题');
  expect(document.querySelector('.study-result-details .study-review-category')).toBeNull();
  await click('收录所选');
  expect(generationCalls().at(-1)).toMatchObject({action:'study-adopt',taskId:other.id,chosenIds:['mistake']});
  await click('查看全部');
  expect(document.querySelectorAll('.study-annotation')).toHaveLength(2);
});

it('opens a whole-file draft from the reader toolbar', async () => {
  tasks = [study({mode:'material',annotationIds:[]})];
  await render();
  await click('核对整理草稿');
  expect(document.querySelector('.study-result-link[aria-expanded=true]')).toBeTruthy();
  expect(document.querySelector('.study-draft-title')?.textContent).toBe('概念整理');
});

it('limits annotations, draft counts and selected drafts to the current material',async()=>{
  annotations=[annotation(),annotation('foreign',second)];
  tasks=[study({id:'foreign-task',materialIds:['second'],sections:[{...study().sections[0],title:'其他资料草稿',refs:[{...reference,materialId:'second'}]}]}),study()];
  await render();await openAnnotations();
  expect(document.querySelectorAll('.study-annotation')).toHaveLength(1);
  expect(byLabel('学习整理').textContent).toBe('学习整理 1');
  expect(container.textContent).not.toContain('跨文件');
  await openResult();
  expect(document.querySelector('.study-result-link[aria-expanded=true]')).toBeTruthy();
  expect(document.querySelector('.study-draft-title')?.textContent).toBe('概念整理');
  expect(container.textContent).not.toContain('其他资料草稿');expect(byLabel('选择整理草稿')).toBeNull();
});
it('clears the previous material selection when switching files and loads only the new file drafts',async()=>{
  annotations=[annotation(),annotation('foreign',second)];
  tasks=[study(),study({id:'foreign-task',materialIds:['second'],sections:[{...study().sections[0],title:'另一份资料的知识点',refs:[{...reference,materialId:'second'}]}]})];
  await render();await openAnnotations();await selectAnnotation();await render(second);
  expect(document.querySelectorAll('.study-annotation')).toHaveLength(1);
  expect(byLabel<HTMLInputElement>('选择批注 1').checked).toBe(false);
  await openResult();
  expect(document.querySelector('.study-draft-title')?.textContent).toBe('另一份资料的知识点');
  expect(container.textContent).not.toContain('概念整理');
});
it('opens a draft source directly at its current material quote with one click',async()=>{
  tasks=[study({materialIds:['m','second'],sections:[{...study().sections[0],refs:[{...reference,materialId:'second'},reference]}]})];
  await render();await openDrafts();
  expect(document.querySelector('details.study-card-sources')).toBeNull();
  await click('查看出处');
  expect(onReference).toHaveBeenCalledTimes(1);
  expect(onReference).toHaveBeenCalledWith({...reference,anchor:{quote:reference.snippet}});
  expect(document.querySelector('.material-annotation-editor')).toBeNull();
});
it('closes the narrow review drawer when navigating to an original source',async()=>{
  vi.spyOn(HTMLElement.prototype,'clientWidth','get').mockReturnValue(600);tasks=[study()];
  await render();await openDrafts();expect(document.querySelector('.material-review-floating')).not.toBeNull();
  await click('查看出处');
  expect(document.querySelector('.material-review-floating')).toBeNull();
  expect(onReference).toHaveBeenCalledWith({...reference,anchor:{quote:reference.snippet}});
});
it('reviews and adopts only current material sections from a historical mixed file draft',async()=>{
  tasks=[study({materialIds:['m','second'],sections:[study().sections[0],{...study().sections[0],id:'foreign',title:'其他资料草稿',refs:[{...reference,materialId:'second'}]}]})];
  await render();await openDrafts();expect(document.querySelectorAll('.study-candidate')).toHaveLength(1);
  await click('收录所选');await click('确认收录');
  expect(generationCalls().at(-1)?.chosenIds).toEqual(['section']);
});
it('preserves another file personal edits when saving the current file from a mixed draft',async()=>{
  tasks=[study({materialIds:['m','second'],sections:[study().sections[0],{...study().sections[0],id:'foreign',title:'其他资料草稿',refs:[{...reference,materialId:'second'}]}]})];
  const foreign={title:'另一份资料的个人修订',body:'仍未保存的个人理解'};
  localStorage.setItem('lms.study.draft:task',JSON.stringify({section:{title:'概念整理',body:'当前资料的修订'},foreign}));
  await render();await openDrafts();await click('保存草稿');
  expect(generationCalls().at(-1)?.edits).toEqual([{id:'section',title:'概念整理',body:'当前资料的修订'}]);
  expect(localStorage.getItem('lms.study.draft:task')).toBe(JSON.stringify({foreign}));
  expect(tasks[0].sections[1].body).toBe('原文已有解释');
  expect(button('收录所选').disabled).toBe(false);
  await render(second);await openResult();expect(document.querySelector('.study-draft-title')?.textContent).toBe(foreign.title);
  await click('保存草稿');expect(generationCalls().at(-1)?.edits).toEqual([{id:'foreign',...foreign}]);expect(tasks[0].sections[1].body).toBe(foreign.body);
});
it('displays existing model errors using the AI assistant name while retaining completed drafts',async()=>{
  tasks=[study({state:'partial',error:'DeepSeek 返回了无法读取的内容，没有创建新版本，请重试。',warnings:['deepseek-flash 暂时不可用']})];
  await render();await openDrafts();
  expect(container.textContent).not.toMatch(/deepseek/i);expect(container.textContent).toContain('AI 助手');
  expect(container.textContent).toContain('已完成的草稿已保留');expect(document.querySelectorAll('.study-candidate')).toHaveLength(1);
});
it('explains actual question coverage and locates AI answers by question identity',async()=>{
  const questions=parseOriginalQuestions({id:'m',name:material.name},[{page:1,text:'单选题'},{page:2,text:'1.居民将现金存入活期存款'},{page:3,text:'A.收益性 B.流动性 C.风险性 D.偿还性'},{page:4,text:'2.通常情况下，当市场利率低于息票率时，发债企业多采用（）。'},{page:5,text:'A.折价发行 B.溢价发行 C.等价发行 D.止损价发行'},{page:6,text:'3.下列属于长期信用工具的是（）。'},{page:7,text:'A.普通股 B.支票 C.汇票 D.银行承兑汇票'}]);
  expect(questions).toHaveLength(3);questions[0]={...questions[0],answer:'B',answerSource:'ai',explanation:'活期存款的流动性较强。'};
  tasks=[study({state:'partial',routing:'auto',sourceQuestions:questions,sections:questions.slice(0,2).map(question=>({id:question.id,title:`单选题 ${question.number}`,body:'【答案】B',question,refs:question.sources.map(source=>({...source,materialId:'m'})),review:'pending'})),warnings:['题1（p2 题干、p3 选项）answerSource 为 ai。','所选页面没有原文讲解，因此 sections 为空。','page 21 没有题干，请核对。']})];
  await render();await openDrafts();
  expect(document.querySelector('.study-result-summary')?.textContent).toBe('有 1 道已识别的题尚未整理。');
  expect(document.querySelector('.study-draft-hint')).toBeNull();
  const details=document.querySelector<HTMLDetailsElement>('.study-warnings')!;
  expect(details).not.toBeNull();expect(details.open).toBe(false);
  expect(details.querySelector('summary')?.textContent).toBe('整理说明（2 项）');
  expect(details.textContent).toContain('部分答案与解析由 AI 补充');expect(details.textContent).not.toMatch(/questionIds|sections|answerSource|原文位置|单选题第|未生成知识点|有内容需要核对/);
  expect(document.querySelector('.study-draft-body')?.textContent).toContain('【AI 补充答案】B');
  expect(document.querySelectorAll('.study-draft-body')[1]?.textContent).toContain('原文未提供答案');
  expect(details.querySelector('button')).toBeNull();
  expect(document.querySelectorAll('.study-candidate')).toHaveLength(2);expect(generationCalls()).toEqual([]);
});
it.each([
  ['ready',1,undefined],
  ['partial',1,undefined],
  ['ready',0,'本次没有可收录的内容。'],
  ['partial',0,'本次没有可收录的内容。'],
  ['failed',0,'整理未完成。'],
  ['queued',0,undefined],
  ['running',1,undefined],
] as const)('explains the actual %s result with %i visible drafts',async(state,count,expected)=>{
  tasks=[study({state,sections:count?study().sections:[]})];await render();await openDrafts();
  expect(document.querySelector('.study-result-summary')?.textContent).toBe(expected);
  expect(document.querySelector('.study-warnings')).toBeNull();
});
it('counts only the current file and resets expanded checks when switching drafts',async()=>{
  const warnings=['练习题.docx：提取不完整，请检查未识别位置。'];
  tasks=[study({materialIds:['m','second'],warnings,sections:[...study().sections,{...study().sections[0],id:'foreign',refs:[{...reference,materialId:'second'}]}]}),study({id:'older',warnings})];
  await render();await openDrafts();
  expect(document.querySelector('.study-result-summary')).toBeNull();
  document.querySelector<HTMLDetailsElement>('.study-warnings')!.open=true;
  await openResult(1);
  expect(document.querySelector<HTMLDetailsElement>('.study-warnings')!.open).toBe(false);
});
it('restores the review width and supports keyboard resizing within readable pane limits', async () => {
  localStorage.setItem('lms.study.review-width:c', '430'); await render(); await openAnnotations();
  const separator = byLabel<HTMLDivElement>('调整资料预览和批注栏宽度');
  expect(separator.getAttribute('aria-orientation')).toBe('vertical'); expect(separator.getAttribute('aria-valuenow')).toBe('430');
  await act(async () => separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })));
  expect(separator.getAttribute('aria-valuenow')).toBe('446'); expect(localStorage.getItem('lms.study.review-width:c')).toBe('446');
  await act(async () => separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })));
  expect(separator.getAttribute('aria-valuenow')).toBe('768');
  await act(async () => separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
  expect(separator.getAttribute('aria-valuenow')).toBe('280');
  await act(async () => separator.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  expect(separator.getAttribute('aria-valuenow')).toBe('360'); expect(generationCalls()).toHaveLength(0);
});

it('offers only notebook for an excerpt without questions and never calls AI when choosing a destination', async () => {
  await render(); await click('选择原文文字');
  expect(byLabel('批注整理要求')).toBeNull();
  const options = [...document.querySelectorAll<HTMLInputElement>('[aria-label="批注收录去向"] input[type="radio"]')];
  expect(options.map(option => option.value)).toEqual(['notebook', 'practice', 'mistakes']);
  expect(options.filter(option=>option.disabled).map(option=>option.value)).toEqual(['practice','mistakes']);
  expect(options[0].checked).toBe(true);
  for (const option of options) await act(async () => option.click());
  expect(generationCalls()).toHaveLength(0);
});

it('opens annotation editing only from its dedicated action and keeps the selected preset',async()=>{
  annotations[0].instruction=studyPresets.qa.description;await render();await openAnnotations();
  const card=document.querySelector('.study-annotation')!;
  await act(async()=>card.querySelector<HTMLElement>('.annotation-quote')!.click());
  expect(onReference).not.toHaveBeenCalled();expect(document.querySelector('.material-annotation-editor')).toBeNull();
  const editButton=byLabel<HTMLButtonElement>('编辑原文批注 1');expect(editButton).toBeTruthy();
  expect(editButton.nextElementSibling).toBe(byLabel('删除批注 1'));
  await act(async()=>editButton.click());
  expect(onReference).toHaveBeenCalledWith(expect.objectContaining({materialId:material.id,anchor:expect.objectContaining({quote:'汇率'})}));
  expect(document.querySelector('.material-annotation-editor')).not.toBeNull();
  expect(document.querySelector<HTMLInputElement>('[aria-label="批注收录去向"] input[value="notebook"]')!.checked).toBe(true);expect(generationCalls()).toEqual([]);
});

it('shows the chosen organization option below the quote without the redundant file or source text',async()=>{
  annotations[0].instruction=studyPresets.compare.description;await render();await openAnnotations();
  const cards=document.querySelectorAll('.study-annotation');
  expect(cards[0].querySelector('.annotation-instruction')?.textContent).toContain('对比辨析');
  expect(cards[0].textContent).not.toContain(material.name);expect(cards[0].textContent).not.toContain('查看出处');
  expect(cards[1].querySelector('.annotation-instruction')?.textContent).toContain('活页笔记本');
  expect(cards[1].textContent).not.toContain(annotations[1].instruction);
});

it('shows only the annotation editor until saving or cancelling returns to the batch list',async()=>{
  await render();await openAnnotations();await selectAnnotation();
  await act(async()=>byLabel<HTMLButtonElement>('编辑原文批注 1').click());
  expect(document.querySelector('.study-annotation')).toBeNull();expect(button('收录所选批注')).toBeUndefined();
  await act(async()=>byLabel<HTMLButtonElement>('取消编辑批注').click());
  expect(byLabel<HTMLInputElement>('选择批注 1').checked).toBe(true);
  await act(async()=>byLabel<HTMLButtonElement>('编辑原文批注 1').click());
  await act(async()=>document.querySelector<HTMLInputElement>('[aria-label="批注收录去向"] input[value="notebook"]')!.click());
  await click('保存批注');expect(document.querySelector('.material-annotation-editor')).toBeNull();
  expect(document.querySelectorAll('.study-annotation').length).toBeGreaterThan(0);expect(button('收录所选批注')).toBeTruthy();
  expect(calls.at(-1)).toMatchObject({id:'a',revision:1,destination:'notebook'});expect(generationCalls()).toEqual([]);
});

it('reads drafts as cards and opens inputs only for explicit editing, then saves without adopting',async()=>{
  tasks=[study()];await render();await openDrafts();
  expect(byLabel('知识点 1 正文')).toBeNull();expect(document.querySelector('.study-draft-title')?.textContent).toBe('概念整理');
  await editDraft();await edit('知识点 1 正文','核对后的正文');await click('保存草稿');
  expect(byLabel('知识点 1 正文')).toBeNull();expect(document.querySelector('.study-candidate')?.textContent).toContain('核对后的正文');
  expect(tasks[0].sections[0].review).toBe('pending');expect(generationCalls().map(call=>call.action)).toEqual(['study-edit']);
});

it('separates labeled draft paragraphs while preserving the original body for editing',async()=>{
  const next=study(),body='【定义】金融远期的定义。 【要点】约定交割价格。\n【示例（AI 补充）】一个简短例子。';next.sections[0].body=body;tasks=[next];
  await render();await openDrafts();
  const paragraphs=[...document.querySelectorAll('.study-draft-body>p')];
  expect(paragraphs.map(paragraph=>paragraph.textContent)).toEqual(['【定义】金融远期的定义。','【要点】约定交割价格。','【示例（AI 补充）】一个简短例子。']);
  expect(paragraphs.map(paragraph=>paragraph.querySelector('strong')?.textContent)).toEqual(['【定义】','【要点】','【示例（AI 补充）】']);
  expect(document.querySelector('.study-annotation .study-candidate .study-draft-body')).toBeTruthy();
  await editDraft();expect(byLabel<HTMLTextAreaElement>('知识点 1 正文').value).toBe(body);
});

it('keeps adopted cards readable without editing controls and opens their notebook location',async()=>{
  const next=study();next.sections[0].review='adopted';next.sections[0].adopted=[{pageId:'page',pageTitle:'个人页面',chapterTitle:'已有章节'}];tasks=[next];
  await render();await openDrafts();expect(container.textContent).toContain('已收录');
  expect(byLabel('编辑草稿 1')).toBeNull();expect(document.querySelector('.study-draft-actions')).toBeNull();expect(byLabel('知识点 1 正文')).toBeNull();
  await act(async()=>byLabel<HTMLButtonElement>('打开活页 1').click());expect(onNotebook).toHaveBeenCalledWith('page');expect(generationCalls()).toEqual([]);
});

it('previews a hovered annotation from the current file without opening its editor or changing the selection',async()=>{
  await render();await openAnnotations();
  const card=document.querySelectorAll('.study-annotation')[1];
  await act(async()=>card.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})));
  expect(previewAnnotations.highlightedId).toBe('b');expect(previewAnnotations.focusAnchor).toEqual(annotations[1].anchor);
  expect(byLabel<HTMLInputElement>('选择批注 2').checked).toBe(false);expect(onReference).not.toHaveBeenCalled();expect(document.querySelector('.material-annotation-editor')).toBeNull();
  await act(async()=>card.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})));
  await act(async()=>new Promise(resolve=>setTimeout(resolve,150)));
  expect(previewAnnotations.highlightedId).toBeUndefined();expect(generationCalls()).toHaveLength(0);
});

it('keeps the source preview during a brief pointer exit and reentry',async()=>{
  await render();await openAnnotations();const card=document.querySelectorAll('.study-annotation')[1];
  await act(async()=>card.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})));
  await act(async()=>card.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,relatedTarget:document.body})));
  expect(previewAnnotations.highlightedId).toBe('b');
  await act(async()=>card.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})));
  await act(async()=>new Promise(resolve=>setTimeout(resolve,150)));
  expect(previewAnnotations.highlightedId).toBe('b');expect(onReference).not.toHaveBeenCalled();
});

it('saves a text annotation without any AI request', async () => {
  await render(); await click('选择原文文字'); await click('保存批注');
  expect(calls).toHaveLength(1); expect(calls[0]).toMatchObject({ confirmedText: true, destination:'notebook',supplementAnswers:false, anchor: { quote: '汇率' } });
  expect(generationCalls()).toHaveLength(0);
});

const imageSelection=(quote='区域名词')=>({kind:'region' as const,quote,prefix:'',suffix:'',rects:[{x:.1,y:.1,width:.2,height:.2}],displayPage:1,image:'data:image/png;base64,crop'});
it('organizes only the newly boxed questions in the chosen direction with one click',async()=>{
  configured=false;
  const quote='1. My sister ____ to school by bike every day.\nA. go\nB. goes';
  await render();
  await openAnnotations(); await selectAnnotation();
  await act(async()=>previewAnnotations.onPick?.(imageSelection(quote)));
  await act(async()=>previewAnnotations.composer!.onDetails());
  await act(async()=>document.querySelector<HTMLInputElement>('input[value="practice"]')!.click());
  await click('开始整理');
  expect(calls).toHaveLength(2);
  expect(calls[0]).toMatchObject({confirmedText:true,destination:'practice',anchor:{quote}});
  expect(generationCalls()).toEqual([expect.objectContaining({action:'study-organize',annotationIds:['saved'],materialIds:['m'],confirmed:true})]);
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.querySelector('.study-result-link[aria-expanded=true]')).toBeTruthy();
});

it('keeps the saved selection ready to retry when quick organization fails',async()=>{
  failedAction='study-organize';
  await render();
  await act(async()=>previewAnnotations.onPick?.(imageSelection()));
  expect(previewAnnotations.composer?.organizeHint).toContain('AI');
  await act(async()=>previewAnnotations.composer!.onOrganize());
  expect(calls).toHaveLength(2);
  expect(byLabel('选择批注 3').checked).toBe(true);
  expect(button('收录所选批注').disabled).toBe(false);
  expect(container.textContent).toContain('请求失败，草稿已保留');
});

it('requires explicit review for a low-confidence image-only crop', async () => {
  recognizedConfidence=62;
  await render(); await act(async()=>previewAnnotations.onPick?.(imageSelection('')));
  expect(calls[0]).toMatchObject({action:'recognize',image:imageSelection().image});
  await openAnnotations(); await click('保存批注');
  expect(byLabel<HTMLInputElement>('选择批注 3').disabled).toBe(true);
  await click('核对识别文字');
  expect(document.querySelector<HTMLDetailsElement>('.annotation-recognition')?.open).toBe(true);
  expect(byLabel<HTMLTextAreaElement>('核对选区文字').value).toBe('区域名词');
  const confirmation=document.querySelector<HTMLInputElement>('.annotation-recognition input[type="checkbox"]')!;
  await act(async()=>confirmation.click());
  await click('保存批注');
  const selected=byLabel<HTMLInputElement>('选择批注 3');
  expect(selected.disabled).toBe(false);
  expect(selected.checked).toBe(true);
  expect(button('收录所选批注').disabled).toBe(false);
  expect(generationCalls()).toHaveLength(0);
});
it('switches between grab, box and text tools without requesting AI',async()=>{
  await render();await click('浏览');expect(previewAnnotations.mode).toBe('pan');
  const openTools=()=>act(async()=>button('批注').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true})));
  await openTools();await click('框选批注');expect(previewAnnotations.mode).toBe('region');
  await openTools();await click('文字批注');expect(previewAnnotations.mode).toBe('text');expect(generationCalls()).toEqual([]);
});
it.each([
  ['docx',material.mime],
  ['txt','text/plain'],
  ['pdf','application/pdf'],
  ['pptx','application/vnd.openxmlformats-officedocument.presentationml.presentation'],
])('saves native %s region text and screenshot without OCR',async(extension,mime)=>{
  const quote='3. Did Leo ___ his homework before dinner yesterday?';
  await render({...material,name:'资料.'+extension,mime});
  await act(async()=>previewAnnotations.onPick?.(imageSelection(quote)));
  expect(calls).toEqual([]);
  expect(previewAnnotations.composer?.needsReview).toBe(false);
  await act(async()=>previewAnnotations.composer!.onDetails());
  expect(document.querySelector('.annotation-recognition input[type="checkbox"]')).toBeNull();
  await click('保存批注');
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({confirmedText:true,image:imageSelection().image,anchor:{quote}});
  expect(byLabel<HTMLInputElement>('选择批注 3').checked).toBe(true);
});
it('saves edited native region text without a separate confirmation',async()=>{
  await render();await act(async()=>previewAnnotations.onPick?.(imageSelection()));
  await act(async()=>previewAnnotations.composer!.onDetails());
  const field=document.querySelector<HTMLTextAreaElement>('.annotation-recognition textarea')!;
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')!.set!.call(field,'手动修改');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await click('保存批注');
  expect(calls.at(-1)).toMatchObject({confirmedText:true,anchor:{quote:'手动修改'}});
});
it.each([
  ['unchanged','区域名词',false,true],
  ['edited','先前手动修改',false,false],
  ['stale','区域名词',true,false],
] as const)('keeps the saved quote and handles %s original-text annotations',async(_case,quote,stale,confirmedText)=>{
  const saved={...annotation('legacy'),stale,confirmedText:false,anchor:{...imageSelection(quote),recognition:{sourceText:'区域名词',ocrText:'其他识别结果',confidence:62}}};
  annotations.push(saved);
  await render();await act(async()=>previewAnnotations.onAnnotationOpen?.(saved));
  expect(document.querySelector<HTMLTextAreaElement>('.annotation-recognition textarea')?.value).toBe(quote);
  await click('保存批注');
  expect(calls.at(-1)).toMatchObject({id:'legacy',revision:1,confirmedText,anchor:{quote}});
});
it('ignores recognition that finishes after the user cancels the selection',async()=>{
  let finish!:(value:Response)=>void;recognitionResponse=new Promise(resolve=>{finish=resolve;});await render();await act(async()=>previewAnnotations.onPick?.(imageSelection('')));
  expect(previewAnnotations.composer!.busy).toBe('识别选区文字');await act(async()=>previewAnnotations.composer!.onCancel());await act(async()=>finish(response({text:'旧识别结果',confidence:99})));
  expect(previewAnnotations.pending).toBeUndefined();expect(previewAnnotations.composer).toBeUndefined();expect(document.querySelector('.material-annotation-editor')).toBeNull();
});

it('keeps confirmation concise with the actual selected files and count, and cancels without sending', async () => {
  annotations.forEach(item=>item.instruction=studyPresets.concepts.description);localStorage.setItem('lms.study.consent:c', 'true'); await render(); await openAnnotations(); await selectAnnotation(); await selectAnnotation(2); await click('收录所选批注');
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('补充概念解释'); expect(dialog.textContent).toContain(material.name); expect(dialog.textContent).not.toContain(second.name); expect(dialog.textContent).toContain('2 条');
  expect(dialog.textContent).toContain('整理方式');expect(dialog.textContent).toContain('整理范围');
  expect(dialog.textContent).not.toContain('DeepSeek');expect(dialog.textContent).not.toContain('视觉与文字');expect(generationCalls()).toHaveLength(0);
  await click('取消'); expect(document.querySelector('[role="dialog"]')).toBeNull(); expect(generationCalls()).toHaveLength(0);
});

it('hides saved marks during browsing and panning, and shows them in annotation and draft review',async()=>{
  tasks=[study()];await render();expect(previewAnnotations.annotations).toEqual([]);
  await openAnnotations();expect(previewAnnotations.annotations?.map(item=>item.id)).toEqual(['a','b']);
  await act(async()=>byLabel<HTMLButtonElement>('浏览').click());expect(previewAnnotations.mode).toBe('pan');expect(previewAnnotations.annotations).toEqual([]);
  await openAnnotations();expect(previewAnnotations.annotations).toEqual([]);
  await openResult();
  expect(previewAnnotations.annotations?.map(item=>item.id)).toEqual(['a','b']);
  await act(async()=>byLabel<HTMLButtonElement>('关闭审核栏').click());expect(previewAnnotations.annotations).toEqual([]);
});

it('previews hovered and selected cards during panning, then restores clean browsing',async()=>{
  await render();await click('浏览');await openAnnotations();expect(previewAnnotations.annotations).toEqual([]);
  await act(async()=>document.querySelector('.study-annotation')!.dispatchEvent(new MouseEvent('mouseover',{bubbles:true})));
  expect(previewAnnotations.highlightedId).toBe('a');expect(previewAnnotations.mode).toBe('browse');expect(previewAnnotations.focusAnchor?.quote).toBe('汇率');
  await act(async()=>document.querySelector('.study-annotation')!.dispatchEvent(new MouseEvent('mouseout',{bubbles:true})));
  await act(async()=>new Promise(resolve=>setTimeout(resolve,150)));expect(previewAnnotations.mode).toBe('pan');expect(previewAnnotations.annotations).toEqual([]);
  await selectAnnotation(1);expect(previewAnnotations.highlightedId).toBe('a');
  await selectAnnotation(2);expect(previewAnnotations.highlightedId).toBe('b');expect(previewAnnotations.annotations?.map(item=>item.id)).toEqual(['a','b']);
  await selectAnnotation(2);expect(previewAnnotations.highlightedId).toBe('a');await selectAnnotation(1);expect(previewAnnotations.annotations).toEqual([]);
});

it('automatically routes whole-file content independently of selected annotation presets',async()=>{
  annotations.forEach(item=>item.instruction=studyPresets.concepts.description);await render();await click('用这份资料出题');
  const dialog=document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain('自动识别知识与题目');expect(dialog.textContent).toContain('整份资料');expect(dialog.textContent).not.toContain('补充概念解释');expect(generationCalls()).toEqual([]);
  await click('开始整理');
  expect(generationCalls()).toEqual([{action:'study-organize',courseId:'c',mode:'material',preset:'notes',routing:'auto',materialIds:['m'],annotationIds:[],supplementAnswers:false,confirmed:true}]);
});

it('asks before supplementing answers and sends the opt-in only on confirmation',async()=>{
  await render();await click('用这份资料出题');
  const toggle=document.querySelector<HTMLButtonElement>('[role="switch"][aria-label="AI 补充答案与解析"]')!;
  expect(toggle).not.toBeNull();expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('缺少答案');
  await act(async()=>toggle.click());expect(toggle.getAttribute('aria-checked')).toBe('true');expect(generationCalls()).toEqual([]);
  await click('开始整理');expect(generationCalls()[0]).toMatchObject({routing:'auto',supplementAnswers:true,confirmed:true});
});

it('discards a canceled answer-supplement choice without calling AI',async()=>{
  await render();await click('用这份资料出题');
  await act(async()=>document.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
  await click('取消');await click('用这份资料出题');
  expect(document.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false');expect(generationCalls()).toEqual([]);
});

it('reviews and adopts question drafts into knowledge practice without flushing or writing a notebook',async()=>{
  const question=parseOriginalQuestions({id:'m',name:material.name},[{page:1,text:'名词解释\n1.汇率'}])[0];
  tasks=[study({mode:'material',routing:'auto',sections:[{id:'q',title:'汇率',body:studyQuestionBody(question),refs:[reference],destination:'practice',question,review:'pending'}]})];
  await render();await openDrafts();expect(byLabel<HTMLSelectElement>('草稿 1 收录去向').value).toBe('practice');
  expect(button('收录所选').disabled).toBe(false);
  expect(button('审核通过')).toBeUndefined();
  expect(generationCalls()).toEqual([]);await editDraft();await edit('题目 1 答案','已核对的参考答案');
  await click('收录所选');
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(generationCalls().map(call=>call.action)).toEqual(['study-edit','study-adopt']);
  const request=generationCalls().find(call=>call.action==='study-adopt');expect(request?.targets).toEqual([]);expect(request).not.toHaveProperty('notebookRevision');expect(notebook.flush).not.toHaveBeenCalled();
  expect(byLabel<HTMLButtonElement>('打开知识点巩固 1')).toBeTruthy();await act(async()=>byLabel<HTMLButtonElement>('打开知识点巩固 1').click());expect(onPractice).toHaveBeenCalledWith('m','knowledge');expect(onNotebook).not.toHaveBeenCalled();
});

it.each(['notes', 'concepts', 'compare', 'qa'])('sends only the confirmed %s preset and selection, then collects without opening the result', async preset => {
  annotations[1].instruction=studyPresets[preset as StudyPreset].description;await render(); await openAnnotations(); await selectAnnotation(2); await click('收录所选批注'); await click('确认并收录');
  expect(generationCalls()[0]).toEqual({ action: 'study-organize', courseId: 'c', mode: 'annotations', materialIds: ['m'], annotationIds: ['b'], preset, confirmed: true });
  expect(generationCalls()[1]).toMatchObject({action:'study-adopt',autoReview:true});
  expect(button('返回批注列表')).toBeUndefined(); expect(document.querySelector('.study-annotation')?.parentElement?.textContent).toContain('已收录');
});

it('organizes mixed presets separately after confirming their actual selection',async()=>{
  annotations[0].instruction=studyPresets.notes.description;annotations[1].instruction=studyPresets.qa.description;
  await render();await openAnnotations();await selectAnnotation();await selectAnnotation(2);await click('收录所选批注');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('复习问答');expect(generationCalls()).toHaveLength(0);
  await click('确认并收录');
  expect(generationCalls().filter(call=>call.action==='study-organize')).toEqual([
    {action:'study-organize',courseId:'c',mode:'annotations',materialIds:['m'],annotationIds:['a'],preset:'notes',confirmed:true},
    {action:'study-organize',courseId:'c',mode:'annotations',materialIds:['m'],annotationIds:['b'],preset:'qa',confirmed:true},
  ]);
});

it('preserves a submitted preset group when a later group fails and allows retry',async()=>{
  annotations[0].instruction=studyPresets.notes.description;annotations[1].instruction=studyPresets.qa.description;failedAction='study-organize:qa';
  await render();await openAnnotations();await selectAnnotation();await selectAnnotation(2);await click('收录所选批注');await click('确认并收录');
  expect(tasks).toHaveLength(1);expect(tasks[0].annotationIds).toEqual(['a']);expect(document.querySelector('[role="dialog"]')?.textContent).toContain('请求失败');
  failedAction='';await click('确认并收录');expect(tasks).toHaveLength(2);expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it('continues an interrupted task with its original preset and IDs rather than the current annotation selection', async () => {
  tasks = [study({ preset: 'qa', materialIds: ['m'], annotationIds: ['b'], state: 'partial', done: 1, total: 2, error: '上一批次失败' })];
  annotations[0].instruction=studyPresets.concepts.description;await render(); await openAnnotations(); await selectAnnotation(); await openResult();
  await click('继续未完成批次'); expect(document.querySelector('[role="dialog"]')?.textContent).toContain('复习问答'); await click('同意并生成草稿');
  expect(generationCalls()[0]).toMatchObject({ taskId: 'task', preset: 'qa', annotationIds: ['b'], materialIds: ['m'] });
});

it('retains AI supplementation and question-origin labels after a local edit and explicit save', async () => {
  const next = study({ preset: 'concepts' }); next.sections[0].generation = { ...next.sections[0].generation!, contentOrigin: 'ai-supplement' }; tasks = [next];
  await render(); await openDrafts(); expect(container.textContent).toContain('AI 补充解释'); expect(document.querySelector('.study-card-source')?.getAttribute('title')).toBe('提问出处，非答案依据');
  await editDraft();
  await edit('知识点 1 正文', '人工修订的补充说明'); await click('保存草稿');
  expect(container.textContent).toContain('AI 补充解释'); expect(tasks[0].sections[0].generation?.contentOrigin).toBe('ai-supplement'); expect(tasks[0].sections[0].review).toBe('pending');
});

it('restores a local draft on refresh and automatically reviews the edited content on collection', async () => {
  const next = study(); next.sections[0].review = 'approved'; tasks = [next];
  localStorage.setItem('lms.study.draft:task', JSON.stringify({ section: { title: '恢复后的标题', body: '恢复后的个人修订', excluded: false } }));
  await render(); await openDrafts(); await editDraft();expect(byLabel<HTMLInputElement>('知识点 1 标题').value).toBe('恢复后的标题'); expect(button('收录所选').disabled).toBe(false);
  expect(generationCalls()).toEqual([]);
  await click('收录所选'); await changeSelect('知识点收录位置', 'page:page'); await click('确认收录');
  expect(generationCalls().at(-1)).toMatchObject({ action: 'study-adopt', chosenIds: ['section'], notebookRevision: 5, targets: [{ sectionId: 'section', pageId: 'page' }] }); expect(notebook.flush).toHaveBeenCalled();
});

it('preserves the reviewed draft and never adopts if existing notebook edits cannot synchronize', async () => {
  const next = study(); next.sections[0].review = 'approved'; tasks = [next]; vi.mocked(notebook.flush).mockResolvedValue(false);
  await render(); await openDrafts(); await click('收录所选'); await click('确认收录');
  expect(generationCalls().filter(call => call.action === 'study-adopt')).toHaveLength(0); expect(document.body.textContent).toContain('同步'); expect(document.querySelector('.study-candidate')?.textContent).toContain('原文已有解释');
});

it('keeps stale-source drafts visible but prevents review and adoption', async () => {
  const next = study({ stale: true }); next.sections[0].review = 'approved'; tasks = [next]; annotations[0].stale = true;
  await render(); await openDrafts(); expect(document.querySelector('.study-draft-title')?.textContent).toBe('概念整理'); expect(button('审核通过')).toBeUndefined(); expect(button('收录所选').disabled).toBe(true);
  expect(container.textContent).toContain('来源或批注已变化'); expect(generationCalls()).toHaveLength(0);
});

it('hides withheld server drafts and cached personal edits without destroying the cache', async () => {
  tasks = [study({ withheld: true, sections: [] })]; withheld = ['m'];
  const cached = JSON.stringify({ section: { title: '考试期间秘密标题', body: '考试期间秘密解析', excluded: false } }); localStorage.setItem('lms.study.draft:task', cached);
  await render(); await openDrafts(); expect(container.textContent).not.toContain('秘密'); expect(container.textContent).toContain('未交卷'); expect(byLabel('知识点 1 正文')).toBeNull(); expect(localStorage.getItem('lms.study.draft:task')).toBe(cached);
  expect(generationCalls()).toHaveLength(0);
});

it.each(['exam', 'configuration'])('explains %s and prevents organizing before sending annotations', async reason => {
  if (reason === 'exam') withheld = ['m']; else configured = false;
  await render(); await openAnnotations(); await selectAnnotation();
  expect(button('收录所选批注').disabled).toBe(true); expect(container.textContent).toContain(reason === 'exam' ? '未交卷' : '尚未配置'); expect(generationCalls()).toHaveLength(0);
});

it('keeps the explicit confirmation open after a generation failure and retries the same scope', async () => {
  annotations[0].instruction=studyPresets.compare.description;await render(); await openAnnotations(); await selectAnnotation(); await click('收录所选批注'); failedAction = 'study-organize'; await click('确认并收录');
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('请求失败'); expect(tasks).toHaveLength(0);
  failedAction = ''; await click('确认并收录'); expect(generationCalls()).toHaveLength(3); expect(generationCalls()[1]).toEqual(generationCalls()[0]); expect(generationCalls()[2].action).toBe('study-adopt');
});
