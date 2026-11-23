'use client';
import { workspaceFetch } from '@/lib/workspace-storage';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, Check, FileQuestion, FileText, History, LoaderCircle, Play, Plus, Search, Sparkles } from 'lucide-react';
import { Button } from './ui/button';
import { Markdown } from './markdown';
import { OriginalPracticeCenter, OriginalRound } from './original-practice-center';
import { OriginalPracticeResults } from './original-practice-results';
import { PracticeSolution, PracticeVerdictHeading } from './practice-answer-ui';
import { PracticePanel } from './practice-panel';
import { PaperVariantPractice } from './paper-variant-practice';
import { FilePractice } from './file-practice';
import { MistakeFilePractice } from './mistake-file-practice';
import { PracticeCollectionFile } from './practice-collection';
import { PracticeWorkspace } from './practice-workspace';
import { PracticeHistory } from './practice-history';
import { ExamWorkspace } from './exam-workspace';
import { QuestionStudyControls, usePracticeStudy } from './practice-study-context';
import { hubRequest, HubEmpty, useHubSummary, useStudyCatalog } from './practice-hub';
import { originalRequest } from './use-original-session';
import { blankSession } from '@/lib/practice-session';
import { summarizeOriginalRound } from '@/lib/original-practice-results';
import type { DailyGroup, DailyTask, PracticeArea, PracticeLocation, StudyQuestion, HubRecord, PracticeBackAction } from '@/lib/practice-hub';
import type { OriginalSessionData, QuestionBankData, OriginalQuestion, OriginalSessionState } from '@/lib/question-bank-types';
import type { PracticeData } from '@/lib/practice-store';
import type { Material, Reference, Version } from '@/lib/types';

export type RegisterPracticeLeave = (flush: (() => Promise<boolean>) | null) => void;
type Props = { canPublishAssignments?: boolean; courseId: string; section: PracticeArea; location: PracticeLocation; materials: Material[]; version?: Version; onOpen: (location: PracticeLocation) => void | Promise<void>; onUpload: () => void; onMaterial: (material: Material) => void; onSource: (ref: Reference) => void; onReload: () => Promise<unknown>; notebook: ReactNode; knowledgeSources: ReactNode; registerLeave: RegisterPracticeLeave; registerBackAction?: (action:PracticeBackAction|null)=>void };
export function PracticeActivityPage(props: Props) {
  const { courseId, section, location, materials, version, onOpen, onUpload, onMaterial, onSource, onReload, notebook, knowledgeSources, registerLeave, registerBackAction } = props;
  const activity = location.activity!;
  if (section !== 'papers' && location.collectionId && (activity === 'file' || activity === 'practice' && !location.scope)) return <PracticeCollectionFile key={`${courseId}:${section}:${location.collectionId}`} courseId={courseId} destination={section} id={location.collectionId} onOpen={onOpen}/>;
  if (activity === 'file' && section === 'knowledge' && location.materialId) return <FilePractice courseId={courseId} materialId={location.materialId} onOpen={onOpen} onSource={onSource}/>;
  if (activity === 'file' && section === 'mistakes') return <MistakeFilePractice courseId={courseId} location={location} onOpen={onOpen}/>;
  if (activity === 'daily') return <DailyWorkspace {...props}/>;
  if (activity === 'organize' && section === 'knowledge') return <div className="hub-notebook-activity">{notebook}</div>;
  if (activity === 'favorites' || activity === 'mistakes' || activity === 'notes' || activity === 'organize' && section === 'mistakes') return <QuestionCollection {...props}/>;
  if (activity === 'variants' && (section === 'papers' || section === 'mistakes')) return <PaperVariantPractice courseId={courseId} materials={materials} location={location} onOpen={onOpen} onUpload={onUpload}/>;
  if (activity === 'history') return <PracticeRecords {...props}/>;
  if (activity === 'organize' && section === 'papers') return <div className="hub-function-surface"><div className="hub-activity-intro"><FileText size={24}/><div><h2>试卷与答案整理</h2><p>选择本课程的原卷；读取原题、补充答案与修订按需展开。</p></div></div><PaperManager courseId={courseId} materials={materials} onMaterial={onMaterial} onUpload={onUpload} onReload={onReload} onOpen={onOpen}/><details className="hub-tool-detail"><summary>原题与答案整理</summary><OriginalPracticeCenter canPublishAssignments={props.canPublishAssignments} courseId={courseId} materials={materials} context="paper" management initialMaterialId={location.materialId}/></details></div>;
  if (activity === 'generated' && location.versionId && location.versionId !== version?.id) return <HubEmpty icon={section} title="题组的来源版本已更新" text="旧作答保留在练习记录中。核对新知识点后，再选择当前题组练习。" action="回看练习记录" onClick={() => onOpen({ section, activity: 'history' })}/>;
  if (activity === 'generated') return <PracticePanel expectedScope={location.scope} expectedSetId={location.setId} courseId={courseId} materials={materials} version={version} onRead={() => onOpen({ section, activity: 'organize' })} onSource={onSource} registerLeave={registerLeave}/>;
  if (activity === 'ai' && section === 'knowledge') return <div className="hub-function-surface"><div className="hub-activity-intro"><Sparkles size={23}/><div><h2>从已核对的知识点出题</h2><p>选择知识点后生成一组待核对题目；核对题目、答案和引用后，才能用于练习。</p></div></div><PracticePanel courseId={courseId} materials={materials} version={version} generationOnly onRead={() => onOpen({ section, activity: 'organize' })} onSource={onSource}/><Button onClick={() => onOpen({ section, activity: 'generated' })}>打开已核对题组<ArrowRight size={15}/></Button></div>;
  if (activity === 'sources' && section === 'knowledge') return <div className="hub-knowledge-sources">
    <header className="hub-source-title">
      <div><h2>从资料到知识点</h2><p>整理讲义里的知识点，或读取资料里已有的练习题。</p></div>
      <Button onClick={onUpload}><Plus size={16}/>上传资料</Button>
    </header>
    {knowledgeSources}
    <section className="hub-original-source-panel" aria-label="读取与核对原题">
      <header><span className="hub-source-icon"><FileQuestion size={21} aria-hidden="true"/></span><div><h3>读取与核对原题</h3><p>选择含有练习题的文件，读取原题，核对题干、答案和解析。</p></div></header>
      <OriginalPracticeCenter courseId={courseId} materials={materials} context="knowledge" management inlineManagement initialMaterialId={location.materialId}/>
    </section>
  </div>;
  if (activity === 'sources') return <div className="hub-function-surface">
    <div className="hub-activity-intro"><FileText size={24}/><div><h2>{section === 'mistakes' ? '把已有错题带到这里' : '准备一份原卷'}</h2><p>{section === 'mistakes' ? '上传或选择本课程资料，读取完整题目，核对并归类后加入错题集。' : '选择或导入试卷，保留原题号、共同材料和原始顺序。'}</p></div><Button onClick={onUpload}><Plus size={15}/>上传资料</Button></div>
    {section === 'papers' ? <><PaperManager courseId={courseId} materials={materials} onMaterial={onMaterial} onUpload={onUpload} onReload={onReload} onOpen={onOpen}/><details className="hub-tool-detail"><summary>读取与核对完整原题</summary><OriginalPracticeCenter courseId={courseId} materials={materials} context="paper" management initialMaterialId={location.materialId}/></details></> : <OriginalPracticeCenter courseId={courseId} materials={materials} context="knowledge" management importMistakes initialMaterialId={location.materialId}/>}
  </div>;
  if (activity === 'analysis' || activity === 'variants' || activity === 'ai') return <div className="hub-function-surface"><div className="hub-activity-intro"><Sparkles size={24}/><div><h2>{activity === 'analysis' ? '原卷答案与解析整理' : '围绕一道原题，练习专项变式'}</h2><p>{activity === 'analysis' ? '核对原文答案、关联补充答案文件，或在确认后使用 AI 整理解析。' : '选择原题，核对参考答案与知识点后生成 AI 变式。保留原题及生成依据。'}</p></div></div><OriginalPracticeCenter courseId={courseId} materials={materials} context={section === 'papers' ? 'paper' : 'knowledge'} management initialMaterialId={location.materialId} initialQuestion={location.question}/><Button onClick={() => onOpen({ section, activity: 'practice', variant: activity==='variants' })}>去选择原题或 AI 变式练习<ArrowRight size={15}/></Button></div>;
  return location.legacy ? <ExamWorkspace courseId={courseId} materials={materials} initialMaterialId={location.materialId} initialQuestion={Number(location.question) || 1} registerLeave={registerLeave}/> : <OriginalPracticeCenter courseId={courseId} materials={materials} context={section === 'papers'&&!location.variant ? 'paper' : 'knowledge'} compactRound={activity === 'practice'} registerBackAction={registerBackAction} onSource={onSource} onReviewVariant={question=>{void onOpen({section:'papers',activity:'variants',materialId:question.materialId,question:question.id,variant:true});}} defaultOrigin={location.variant?'variant':undefined} initialMaterialId={location.materialId} initialQuestion={location.question} initialScope={location.scope} initialCollectionId={location.collectionId} selectionOnlyOnEntry={activity === 'practice' && !location.materialId && !location.question && !location.scope} onStart={scope => onOpen({ ...location, scope })} registerLeave={registerLeave}/>;
}

function PaperManager({ courseId, materials, onMaterial, onUpload, onReload, onOpen }: Pick<Props, 'courseId' | 'materials' | 'onMaterial' | 'onUpload' | 'onReload' | 'onOpen'>) {
  const [selected, setSelected] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function addPapers() {
    setBusy(true); setError('');
    try { for (const id of selected) { const response = await workspaceFetch(`/api/materials/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chapter: '历年套卷' }) }); const result = await response.json(); if (!response.ok) throw Error(result.error); } await onReload(); setSelected([]); }
    catch (e) { setError(e instanceof Error ? e.message : '归类失败，请重试。'); } finally { setBusy(false); }
  }
  return <div className="hub-paper-manager"><p className="hub-small-copy">选择本课程中的原卷资料并归入试卷书架。点击资料可以核对识别文字、调整章节或处理来源疑点。</p>{materials.length ? <div className="hub-material-list">{materials.map(material => <div key={material.id}><label><input type="checkbox" checked={selected.includes(material.id)} disabled={busy || material.excluded || !!material.conflictResolution} onChange={e => setSelected(ids => e.target.checked ? [...ids, material.id] : ids.filter(id => id !== material.id))}/><FileText size={17}/><span>{material.name}<small>{material.chapter} · {material.status === 'stored' ? '待提取文字' : material.excluded ? '已排除' : material.conflictResolution ? '来源待处理' : '可核对'}</small></span></label><Button size="sm" variant="ghost" onClick={() => onMaterial(material)}>核对与整理</Button>{material.chapter === '历年套卷' && <Button size="sm" disabled={material.excluded || !!material.conflictResolution} onClick={() => onOpen({ section: 'papers', activity: 'practice', materialId: material.id })}>选择这份原卷</Button>}</div>)}</div> : <HubEmpty icon="papers" title="还没有可选资料" text="上传一份 PDF、Word 或文字试卷，再核对完整原题。" action="上传原卷" onClick={onUpload}/>}<div className="hub-form-actions"><Button variant="primary" disabled={busy || !selected.length} onClick={() => void addPapers()}>{busy && <LoaderCircle className="spin" size={15}/>}将所选 {selected.length} 份归入试卷书架</Button><Button onClick={onUpload}>上传新资料</Button></div>{error && <p role="alert" className="modal-error">{error}</p>}<small className="hub-small-copy">当前课程：{courseId ? '所选资料只在这门课程内整理' : ''}</small></div>;
}

function QuestionCollection({ courseId, section, location, onOpen }: Props) {
  const { data, error, refresh } = useHubSummary(courseId, section), catalog = useStudyCatalog(data), study = usePracticeStudy();
  const [query, setQuery] = useState(location.pageId ?? ''), [source, setSource] = useState(section === 'mistakes' ? 'all' : section), [status, setStatus] = useState('pending'), [busy, setBusy] = useState(''), [actionError, setActionError] = useState('');
  const activity = location.activity;
  const items = catalog.filter(q => (activity === 'favorites' ? q.favorite : activity === 'notes' ? !!q.note : status === 'all' ? q.mistake || q.consolidated : status === 'consolidated' ? q.consolidated : q.mistake) && (source === 'all' || q.section === source) && (!query.trim() || [q.prompt, q.topic, q.sourceName, q.note, ...q.tags, q.section==='papers'?'套卷练习':q.manualWrong?'导入与知识点练习':'知识点练习'].join(' ').toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  async function startQuestion(q: StudyQuestion) {
    setBusy(q.key); setActionError('');
    try {
      if (q.ref.engine === 'original') { const result = await originalRequest({ action: 'original-load', courseId, context: 'knowledge', questionIds: [q.ref.questionId], mode: 'practice', newRound: true }); onOpen({ section, activity: 'practice', scope: result.scope }); }
      else if (q.ref.engine === 'generated') {
        const result = await hubRequest<PracticeData>(`/api/practice?courseId=${encodeURIComponent(courseId)}&versionId=${encodeURIComponent(q.ref.versionId!)}`);
        if (!result.questions.some(question => question.id === q.ref.questionId)) throw Error('这道历史题的来源已更新，可保留笔记与收藏，请核对新来源后练习。');
        await hubRequest('/api/practice', { action: 'save', courseId, versionId: q.ref.versionId, scope: result.scope, revision: result.revision, session: { ...blankSession(), roundId: crypto.randomUUID(), ids: [q.ref.questionId], attempts: result.session?.attempts ?? [] } });
        onOpen({ section, activity: 'generated', versionId: q.ref.versionId });
      } else onOpen({ section, activity: 'practice', materialId: q.ref.materialId, question: q.ref.questionId, legacy: true });
    } catch (e) { setActionError(e instanceof Error ? e.message : '启动失败，请重试。'); } finally { setBusy(''); }
  }
  return <div className="hub-function-surface"><div className="hub-collection-toolbar"><label className="hub-search"><Search size={17}/><input aria-label="搜索题目、标签或笔记" placeholder="搜索题目、知识点、标签或笔记" value={query} onChange={e => setQuery(e.target.value)}/></label><label>练习来源<select aria-label="错题来源筛选" value={source} onChange={e => setSource(e.target.value)}><option value="all">全部来源</option><option value="knowledge">知识点练习</option><option value="papers">套卷练习</option></select></label>{activity !== 'favorites' && activity !== 'notes' && <label>巩固状态<select aria-label="巩固状态筛选" value={status} onChange={e => setStatus(e.target.value)}><option value="pending">待巩固</option><option value="consolidated">已标记巩固</option><option value="all">全部</option></select></label>}</div>{(error || actionError) && <p role="alert" className="modal-error">{error || actionError}<Button size="sm" onClick={refresh}>刷新列表</Button></p>}{!data && !error && <p role="status">正在读取题目与学习状态…</p>}{data && <><div className="hub-list-heading"><span>{items.length} 道题目</span><small>原作答保留；再次答错后重新进入待巩固队列</small></div>{items.length ? <div className="hub-question-list">{items.map(q => <article key={q.key}><div className="hub-question-meta"><span>{q.origin === 'ai' ? 'AI 自编' : q.origin === 'pdf' ? '原卷题号' : '原题'} · {q.topic}</span><small>{q.consolidated ? '已标记巩固' : q.mistake ? q.dueAt && q.dueAt <= new Date().toISOString() ? '到期复习' : '待巩固' : '已收藏'}</small></div><h3>{q.number ? `第 ${q.number} 题 · ` : ''}{q.prompt}</h3><p className="hub-question-source"><FileText size={14}/>{q.sourceName}</p><QuestionStudyControls question={q.ref} editable primaryAction={<Button variant="primary" size="sm" disabled={!q.available || !!busy || study?.loading} onClick={() => void startQuestion(q)}>{busy === q.key ? <LoaderCircle size={14} className="spin"/> : <Play size={14}/>}练习这道题</Button>}/>{!q.available && <p className="hub-small-copy">来源已更新，历史记录与笔记保留</p>}</article>)}</div> : <HubEmpty icon={section} title={activity === 'favorites' ? '收藏值得再看一次的题' : activity === 'notes' ? '把复盘的收获记下来' : query ? '没有找到匹配的题目' : '这里暂时没有待巩固题'} text={activity === 'favorites' ? '答题时点击「收藏题目」，就能在这里回看和重练。' : activity === 'notes' ? '在错题整理中展开「标签与复盘笔记」，记录错因、关键步骤与下次要注意的地方。' : query ? '试试其他知识点、题目文字或标签，也可以清除搜索。' : '完成练习后自动收集错题，或导入已有错题资料。'} action={query ? '清除搜索' : activity === 'notes' ? '整理错题与笔记' : '准备练习资料'} onClick={() => query ? setQuery('') : onOpen({ section, activity: activity === 'notes' ? 'organize' : 'sources' })}/>}</>}</div>;
}

function DailyWorkspace(props: Props) {
  const { courseId, section, location, version, materials, onOpen, onSource, registerLeave, registerBackAction } = props;
  const [task, setTask] = useState<DailyTask | null>(null), [active, setActive] = useState<{ group: DailyGroup; data?: OriginalSessionData | PracticeData } | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const leave = useRef<(() => Promise<boolean>) | null>(null);
  useEffect(() => { let alive = true; if (!location.task) { setError('今日任务尚未安排，请回到主页点击「安排今日练习」。'); return; } void hubRequest<DailyTask>(`/api/practice-daily?courseId=${encodeURIComponent(courseId)}&taskId=${encodeURIComponent(location.task)}`).then(result => { if (alive) setTask(result); }).catch(e => { if (alive) setError(e.message); }); return () => { alive = false; }; }, [courseId, location.task]);
  const register = (fn: (() => Promise<boolean>) | null) => { leave.current = fn; registerLeave(fn); };
  const registerRef = useRef(register); registerRef.current = register;
  const stableRegister = useRef<RegisterPracticeLeave>(fn => registerRef.current(fn)).current;
  async function start(group: DailyGroup) {
    if (!task) return; setBusy(true); setError('');
    try { if (leave.current && !await leave.current()) { setError('当前作答尚未保存，请先重试保存再切换题组。'); return; } const result = await hubRequest<{ task: DailyTask; group: DailyGroup; data?: OriginalSessionData | PracticeData }>('/api/practice-daily', { action: 'start', courseId, taskId: task.id, groupId: group.id }); setTask(result.task); setActive(result); }
    catch (e) { setError(e instanceof Error ? e.message : '任务启动失败，请重试。'); } finally { setBusy(false); }
  }
  async function back() { if (leave.current && !await leave.current()) { setError('当前答案保存失败，请先重试保存。'); return; } setActive(null); setError(''); if (task) setTask(await hubRequest<DailyTask>(`/api/practice-daily?courseId=${encodeURIComponent(courseId)}&taskId=${task.id}`).catch(e => { setError(e.message); return task; })); }
  return <div className="hub-daily-workspace">{error && <p role="alert" className="modal-error">{error}</p>}{!task && !error && <p role="status">正在读取今日任务…</p>}{task && <><div className="hub-task-heading"><div><h2>{task.day} · {section === 'papers' ? '今日原卷' : '今日练习'}</h2><p>当天的题目范围已保留，各来源分别续接；作答进度自动保存。</p></div>{active && <Button onClick={() => void back()}><ArrowLeft size={15}/>回到今日安排</Button>}</div>{!active ? <div className="hub-task-groups">{task.groups.map(group => <section key={group.id}><div><span>{group.engine === 'original' ? <FileText size={20}/> : group.engine === 'generated' ? <Sparkles size={20}/> : <History size={20}/>}</span><div><h3>{group.title}</h3><p>{group.context === 'paper' ? '1 份原卷' : `${group.refs.length} 题`} · {group.finished ? '已完成，可回看' : group.scope ? '进行中，答案已保留' : '尚未开始'}</p></div></div><Button disabled={busy} onClick={() => void start(group)}>{busy ? <LoaderCircle size={15} className="spin"/> : <Play size={15}/>} {group.finished ? '回看这组' : group.scope ? '继续这组' : '开始这组'}<ArrowRight size={15}/></Button></section>)}</div> : active.group.engine === 'original' && active.data ? <OriginalSessionRunner courseId={courseId} initial={active.data as OriginalSessionData} registerLeave={stableRegister} registerBackAction={registerBackAction} onSource={onSource} onReviewVariant={question=>{void onOpen({section:'papers',activity:'variants',materialId:question.materialId,question:question.id,variant:true});}}/> : active.group.engine === 'generated' ? active.data && version && active.group.versionId === version.id ? <PracticeWorkspace key={(active.data as PracticeData).scope} courseId={courseId} version={version} data={active.data as PracticeData} onRead={() => onOpen({ section, activity: 'organize' })} onSource={onSource} registerLeave={stableRegister}/> : <p role="alert">本题组的知识点版本已更新，旧作答保留在练习记录中。</p> : <ExamWorkspace courseId={courseId} materials={materials.filter(material => material.id === active.group.materialId)} questionNumbers={active.group.refs.length ? active.group.refs.map(ref => Number(ref.questionId)) : undefined} initialMaterialId={active.group.materialId} initialQuestion={Number(active.group.refs[0]?.questionId) || 1} registerLeave={stableRegister}/>}</>}</div>;
}
function OriginalSessionRunner({ courseId, initial, registerLeave, registerBackAction, onSource, onReviewVariant }: { courseId: string; initial: OriginalSessionData; registerLeave: RegisterPracticeLeave; registerBackAction?: (action:PracticeBackAction|null)=>void; onSource:Props['onSource']; onReviewVariant:(question:OriginalQuestion)=>void }) {
  const [banks, setBanks] = useState<QuestionBankData[]>([]), [configured, setConfigured] = useState(false), [busy, setBusy] = useState(false);
  const leave = useRef<() => Promise<boolean>>(async () => true);
  useEffect(() => { registerLeave(() => leave.current()); return () => registerLeave(null); }, [registerLeave]);
  useEffect(() => { let alive = true; void hubRequest<{ banks: QuestionBankData[]; configured: boolean }>(`/api/question-banks?courseId=${encodeURIComponent(courseId)}`).then(result => { if (alive) { setBanks(result.banks); setConfigured(result.configured); } }).catch(() => {}); return () => { alive = false; }; }, [courseId]);
  return <div className="original-practice-center"><OriginalRound key={`${initial.scope}:${initial.session.roundId}`} initial={initial} compact onSource={onSource} onReviewVariant={onReviewVariant} registerBackAction={registerBackAction} courseId={courseId} externalBusy={busy} configured={configured} banks={banks} onBanks={result => { if (result.bank) setBanks(items => items.map(bank => bank.id === result.bank!.id ? result.bank! : bank)); }} onBusy={setBusy} onState={() => {}} registerFlush={fn => { leave.current = fn; }}/></div>;
}

function PracticeRecords({ courseId, section, onOpen, onSource, registerBackAction }: Props) {
  const { data, error, refresh } = useHubSummary(courseId, section);
  const [snapshot, setSnapshot] = useState<{ questions: OriginalQuestion[]; session: OriginalSessionState } | null>(null), [readError, setReadError] = useState('');
  const [reviewSnapshot,setReviewSnapshot]=useState<string|boolean>(false);
  const resultGroups=snapshot?summarizeOriginalRound(snapshot.session):null;
  const reviewIds=typeof reviewSnapshot==='string'?[resultGroups?.correctIds,resultGroups?.wrongIds,resultGroups?.pendingIds,resultGroups?.unansweredIds].find(ids=>ids?.includes(reviewSnapshot)):null;
  useEffect(()=>{registerBackAction?.(snapshot?{label:reviewSnapshot?'返回看板':'返回练习记录',onClick:()=>{if(reviewSnapshot)setReviewSnapshot(false);else setSnapshot(null);}}:null);return()=>registerBackAction?.(null);},[snapshot,reviewSnapshot,registerBackAction]);
  const records = (data?.records ?? []).filter(r => section === 'mistakes' || r.section === section);
  async function read(record: HubRecord) {
    setReadError('');
    try { if(record.materialId&&data?.withheldMaterials?.includes(record.materialId))throw Error('这份资料有未交卷考试，交卷后可回看历史答案与解析。'); const history = await hubRequest<{ entries: ({ id: string; questions: OriginalQuestion[]; session: OriginalSessionState })[] }>(`/api/practice?source=original&courseId=${encodeURIComponent(courseId)}`); const entry = history.entries.find(e => e.id === record.id); if (!entry) throw Error('历史快照暂不可用，请刷新后重试。'); if (entry.session.mode === 'exam' && !entry.session.submitted) throw Error('本轮考试尚未交卷，答案与解析暂不展示。'); setReviewSnapshot(false);setSnapshot(entry); }
    catch (e) { setReadError(e instanceof Error ? e.message : '历史读取失败。'); }
  }
  return <div className="hub-function-surface">{(error || readError) && <p role="alert" className="modal-error">{error || readError}<Button size="sm" onClick={refresh}>刷新记录</Button></p>}{!data && !error && <p role="status">正在读取历史记录…</p>}{data && !snapshot && <div className="hub-record-list">{records.length ? records.map((record, i) => <div key={`${record.id}:${i}`}><History size={19}/><div><strong>{record.title}</strong><small>{new Date(record.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · 已答 {record.answered} / {record.total} · {record.finished ? '已结束' : '进行中'}</small></div>{record.engine === 'original' ? <Button size="sm" onClick={() => record.finished ? void read(record) : onOpen({ section, activity: 'practice', scope: record.id })}>{record.finished ? '回看快照' : '继续练习'}</Button> : record.engine === 'pdf' ? <Button size="sm" onClick={() => onOpen({ section, activity: 'practice', legacy: true, materialId: record.materialId })}>回看原卷</Button> : <Button size="sm" onClick={() => document.getElementById('hub-generated-history')?.scrollIntoView({ block: 'start' })}>回看题组记录</Button>}</div>) : <p className="hub-small-copy">完成第一组练习后，每次作答会保存在这里。</p>}</div>}{snapshot&&!reviewSnapshot&&(snapshot.session.mode==='memorize'?<section className="hub-history-snapshot"><h2>本轮背题回看</h2><p>共浏览 {snapshot.session.ids.length} 题，未产生作答或成绩。</p><Button onClick={()=>setReviewSnapshot(true)}>查看题目与答案</Button></section>:<OriginalPracticeResults session={snapshot.session} questions={snapshot.questions} celebrate={false} disabled={false} restartMode={snapshot.session.mode} onRestartMode={()=>{}} onRestart={()=>{}} onReview={id=>setReviewSnapshot(id??true)} readOnly/>)}{snapshot&&reviewSnapshot&&<section className="hub-history-snapshot"><h2>当时的题目与作答</h2><p className="hub-small-copy">只读快照，保留当时的参考答案、作答与判定。</p>{snapshot.questions.filter(q=>!reviewIds||reviewIds.includes(q.id)).map(q => {
      const result=snapshot.session.results[q.id],reference=snapshot.session.mode==='memorize';
      const answer=snapshot.session.answers[q.id];
      return <article key={q.id}><h3>第 {q.number} 题</h3><Markdown text={q.prompt}/>
        {reference||result?<section className="practice-feedback original-round-feedback">
          <PracticeVerdictHeading correct={result?.correct} reference={reference}/>
          <div className="original-feedback-content">
            <PracticeSolution responseLabel="当时的作答" response={reference?undefined:answer??''} answer={q.answer} explanation={q.explanation} showExplanation/>
            {(q.sources.length>0||!!q.answerRefs?.length)&&<div className="original-feedback-tools"><div className="original-feedback-source-actions">
              {q.sources[0]&&<Button size="sm" variant="ghost" onClick={()=>onSource({materialId:q.materialId,...q.sources[0]})}>题目原文</Button>}
              {q.answerRefs?.[0]&&<Button size="sm" variant="ghost" onClick={()=>onSource(q.answerRefs![0])}>定位原文答案</Button>}
            </div></div>}
          </div>
        </section>:<p>当时的作答：{answer||'未答'}</p>}
      </article>;
    })}</section>}{!snapshot&&section !== 'papers' && <div id="hub-generated-history"><PracticeHistory courseId={courseId}/></div>}</div>;
}
