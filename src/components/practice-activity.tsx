'use client';
import { workspaceFetch } from '@/lib/workspace-storage';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, Check, FileQuestion, FileText, History, LoaderCircle, Play, Plus, Search, Sparkles } from 'lucide-react';
import { Button } from './ui/button';
import { usePracticeSources } from './practice-source-filters';
import { Markdown } from './markdown';
import { OriginalPracticeCenter, OriginalRound } from './original-practice-center';
import { OriginalPracticeResults } from './original-practice-results';
import { PracticeSolution, PracticeVerdictHeading } from './practice-answer-ui';
import { PracticePanel } from './practice-panel';
import { KnowledgePracticeAi } from './knowledge-practice-ai';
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
import { practiceRecordsForArea } from '@/lib/practice-hub';
import type { OriginalSessionData, QuestionBankData, OriginalQuestion, OriginalSessionState } from '@/lib/question-bank-types';
import type { PracticeData } from '@/lib/practice-store';
import type { Folder, Material, Reference, Version } from '@/lib/types';

export type RegisterPracticeLeave = (flush: (() => Promise<boolean>) | null) => void;
type Props = { canPublishAssignments?: boolean; courseId: string; section: PracticeArea; location: PracticeLocation; materials: Material[]; folders?: Folder[]; version?: Version; onOpen: (location: PracticeLocation) => void | Promise<void>; onUpload: () => void; onMaterial: (material: Material) => void; onSource: (ref: Reference) => void; onReload: () => Promise<unknown>; notebook: ReactNode; knowledgeSources: ReactNode; registerLeave: RegisterPracticeLeave; registerBackAction?: (action:PracticeBackAction|null)=>void };
export function PracticeActivityPage(props: Props) {
  const { courseId, section, location, materials, folders, version, onOpen, onUpload, onMaterial, onSource, onReload, notebook, knowledgeSources, registerLeave, registerBackAction } = props;
  const activity = location.activity!;
  if (section !== 'papers' && location.collectionId && (activity === 'file' || activity === 'practice' && !location.scope)) return <PracticeCollectionFile key={`${courseId}:${section}:${location.collectionId}`} courseId={courseId} destination={section} id={location.collectionId} onOpen={onOpen}/>;
  if (activity === 'file' && section === 'knowledge' && location.materialId) return <FilePractice courseId={courseId} materialId={location.materialId} onOpen={onOpen} onSource={onSource}/>;
  if (activity === 'file' && section === 'mistakes') return <MistakeFilePractice courseId={courseId} location={location} onOpen={onOpen}/>;
  if (activity === 'daily') return <DailyWorkspace {...props}/>;
  if (activity === 'organize' && section === 'knowledge') return <div className="hub-notebook-activity">{notebook}</div>;
  if (activity === 'favorites' || activity === 'mistakes' || activity === 'notes' || activity === 'organize' && section === 'mistakes') return <QuestionCollection {...props}/>;
  if (activity === 'variants' && (section === 'papers' || section === 'mistakes')) return <PaperVariantPractice courseId={courseId} materials={materials} folders={folders} location={location} onOpen={onOpen} onUpload={onUpload}/>;
  if (activity === 'history') return <PracticeRecords {...props}/>;
  if (activity === 'organize' && section === 'papers') return <div className="hub-function-surface"><div className="hub-activity-intro"><FileText size={24}/><div><h2>试卷与答案整理</h2><p>选择本课程的原卷；读取原题、补充答案与修订按需展开。</p></div></div><PaperManager materials={materials} folders={folders} onMaterial={onMaterial} onUpload={onUpload} onReload={onReload} onOpen={onOpen}/><details className="hub-tool-detail"><summary>原题与答案整理</summary><OriginalPracticeCenter canPublishAssignments={props.canPublishAssignments} courseId={courseId} materials={materials} folders={folders} context="paper" management initialMaterialId={location.materialId}/></details></div>;
  if (activity === 'generated' && location.versionId && location.versionId !== version?.id) return <HubEmpty icon={section} title="题组的来源版本已更新" text="旧作答保留在练习记录中。核对新知识点后，再选择当前题组练习。" action="回看练习记录" onClick={() => onOpen({ section, activity: 'history' })}/>;
  if (activity === 'generated') return <PracticePanel expectedScope={location.scope} expectedSetId={location.setId} courseId={courseId} materials={materials} version={version} onRead={() => onOpen({ section, activity: 'organize' })} onSource={onSource} registerLeave={registerLeave}/>;
  if (activity === 'ai' && section === 'knowledge') return <KnowledgePracticeAi key={courseId} courseId={courseId} materials={materials} folders={props.folders} initialMaterialId={location.materialId} hasLegacyVersion={!!version} onOpen={onOpen} onSource={onSource}/>;
  if (activity === 'sources' && section === 'knowledge') return <div className="hub-knowledge-sources">
    <header className="hub-source-title">
      <div><h2>从资料到知识点</h2><p>整理讲义里的知识点，或读取资料里已有的练习题。</p></div>
      <Button onClick={onUpload}><Plus size={16}/>上传资料</Button>
    </header>
    {knowledgeSources}
    <section className="hub-original-source-panel" aria-label="读取与核对原题">
      <header><span className="hub-source-icon"><FileQuestion size={21} aria-hidden="true"/></span><div><h3>读取与核对原题</h3><p>选择含有练习题的文件，读取原题，核对题干、答案和解析。</p></div></header>
      <OriginalPracticeCenter courseId={courseId} materials={materials} folders={folders} context="knowledge" management inlineManagement initialMaterialId={location.materialId}/>
    </section>
  </div>;
  if (activity === 'sources') return <div className="hub-function-surface">
    <div className="hub-activity-intro"><FileText size={24}/><div><h2>{section === 'mistakes' ? '把已有错题带到这里' : '准备一份原卷'}</h2><p>{section === 'mistakes' ? '上传或选择本课程资料，读取完整题目，核对并归类后加入错题集。' : '选择或导入试卷，保留原题号、共同材料和原始顺序。'}</p></div><Button onClick={onUpload}><Plus size={15}/>上传资料</Button></div>
    {section === 'papers' ? <><PaperManager materials={materials} folders={folders} onMaterial={onMaterial} onUpload={onUpload} onReload={onReload} onOpen={onOpen}/><details className="hub-tool-detail"><summary>读取与核对完整原题</summary><OriginalPracticeCenter courseId={courseId} materials={materials} folders={folders} context="paper" management initialMaterialId={location.materialId}/></details></> : <OriginalPracticeCenter courseId={courseId} materials={materials} folders={folders} context="knowledge" management importMistakes initialMaterialId={location.materialId}/>}
  </div>;
  if (activity === 'analysis' || activity === 'variants' || activity === 'ai') return <div className="hub-function-surface"><div className="hub-activity-intro"><Sparkles size={24}/><div><h2>{activity === 'analysis' ? '原卷答案与解析整理' : '围绕一道原题，练习专项变式'}</h2><p>{activity === 'analysis' ? '核对原文答案、关联补充答案文件，或在确认后使用 AI 整理解析。' : '选择原题，核对参考答案与知识点后生成 AI 变式。保留原题及生成依据。'}</p></div></div><OriginalPracticeCenter courseId={courseId} materials={materials} folders={folders} context={section === 'papers' ? 'paper' : 'knowledge'} management initialMaterialId={location.materialId} initialQuestion={location.question}/><Button onClick={() => onOpen({ section, activity: 'practice', variant: activity==='variants' })}>去选择原题或 AI 变式练习<ArrowRight size={15}/></Button></div>;
  return location.legacy ? <ExamWorkspace courseId={courseId} materials={materials} initialMaterialId={location.materialId} initialQuestion={Number(location.question) || 1} registerLeave={registerLeave}/> : <OriginalPracticeCenter courseId={courseId} materials={materials} folders={folders} context={section === 'papers'&&!location.variant ? 'paper' : 'knowledge'} compactRound={activity === 'practice'} registerBackAction={registerBackAction} onSource={onSource} onReviewVariant={question=>{void onOpen({section:'papers',activity:'variants',materialId:question.materialId,question:question.id,variant:true});}} defaultOrigin={location.variant?'variant':undefined} initialMaterialId={location.materialId} initialQuestion={location.question} initialScope={location.scope} initialCollectionId={location.collectionId} selectionOnlyOnEntry={activity === 'practice' && !location.materialId && !location.question && !location.scope} onStart={scope => onOpen({ ...location, scope })} registerLeave={registerLeave}/>;
}

function PaperManager({ materials, folders, onMaterial, onUpload, onReload, onOpen }: Pick<Props, 'materials' | 'folders' | 'onMaterial' | 'onUpload' | 'onReload' | 'onOpen'>) {
  const [selected, setSelected] = useState<string[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const { visible, controls, pathFor } = usePracticeSources(materials, folders, busy);
  async function addPapers() {
    setBusy(true); setError('');
    try { for (const id of selected) { const response = await workspaceFetch(`/api/materials/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chapter: '历年套卷' }) }); const result = await response.json(); if (!response.ok) throw Error(result.error); } await onReload(); setSelected([]); }
    catch (e) { setError(e instanceof Error ? e.message : '归类失败，请重试。'); } finally { setBusy(false); }
  }
  return <div className="hub-paper-manager"><p className="hub-small-copy">选择本课程中的原卷资料并归入试卷书架。点击资料可以核对识别文字、调整章节或处理来源疑点。</p>{controls}{materials.length ? !!visible.length && <div className="hub-material-list">{visible.map(material => <div key={material.id}><label><input type="checkbox" checked={selected.includes(material.id)} disabled={busy || material.excluded || !!material.conflictResolution} onChange={e => setSelected(ids => e.target.checked ? [...ids, material.id] : ids.filter(id => id !== material.id))}/><FileText size={17}/><span>{material.name}<small>{pathFor(material)}{material.chapter ? ` · ${material.chapter}` : ''} · {material.status === 'stored' ? '待提取文字' : material.excluded ? '已排除' : material.conflictResolution ? '来源待处理' : '可核对'}</small></span></label><Button size="sm" variant="ghost" onClick={() => onMaterial(material)}>核对与整理</Button>{material.chapter === '历年套卷' && <Button size="sm" disabled={material.excluded || !!material.conflictResolution} onClick={() => onOpen({ section: 'papers', activity: 'practice', materialId: material.id })}>选择这份原卷</Button>}</div>)}</div> : <HubEmpty icon="papers" title="还没有可选资料" text="上传一份 PDF、Word 或文字试卷，再核对完整原题。" action="上传原卷" onClick={onUpload}/>}<div className="hub-form-actions"><Button variant="primary" disabled={busy || !selected.length} onClick={() => void addPapers()}>{busy && <LoaderCircle className="spin" size={15}/>}将所选 {selected.length} 份归入试卷书架</Button><Button onClick={onUpload}>上传新资料</Button></div>{error && <p role="alert" className="modal-error">{error}</p>}</div>;
}

function QuestionCollection({ courseId, section, location, materials, folders = [], onOpen }: Props) {
  const { data, error, refresh } = useHubSummary(courseId, section), catalog = useStudyCatalog(data), study = usePracticeStudy();
  const [query, setQuery] = useState(location.pageId ?? ''), [source, setSource] = useState('all'), [file, setFile] = useState(''), [status, setStatus] = useState('pending');
  const [busy, setBusy] = useState(''), [actionError, setActionError] = useState('');
  const activity = location.activity;
  const showStatus = activity !== 'favorites' && activity !== 'notes';
  const relevant = catalog.filter(question =>
    (section === 'mistakes' || question.section === section) &&
    (activity === 'favorites' ? question.favorite : activity === 'notes' ? !!question.note.trim() : question.mistake || question.consolidated)
  );
  const sourceItems = relevant.filter(question => source === 'all' || question.section === source);
  const sourceKey = (question: StudyQuestion) => question.ref.materialId ?? question.sourceMaterialId ?? `label:${question.sourceName}`;
  const folderNames = new Map(folders.map(folder => [folder.id, folder.name]));
  const files = new Map(sourceItems.map(question => {
    const key = sourceKey(question);
    const material = materials.find(item => item.id === key);
    const detail = material && (folderNames.get(material.folderId ?? '') || material.chapter);
    return [key, detail ? `${question.sourceName} · ${detail}` : question.sourceName];
  }));
  const term = query.trim().toLocaleLowerCase();
  const filtered = !!term || !!file || source !== 'all' || showStatus && status !== 'pending';
  const reset = () => { setQuery(''); setSource('all'); setFile(''); setStatus('pending'); };
  const items = sourceItems.filter(question =>
    (!file || sourceKey(question) === file) &&
    (!showStatus || status === 'all' || (status === 'consolidated' ? question.consolidated : question.mistake)) &&
    (!term || [question.prompt, question.topic, question.sourceName, question.note, ...question.tags, files.get(sourceKey(question))].join(' ').toLocaleLowerCase().includes(term))
  );
  const title = activity === 'favorites' ? '收藏题目' : activity === 'notes' ? '复盘笔记' : section === 'mistakes' ? '错题整理' : section === 'papers' ? '套卷错题' : '本板块错题';
  const guide = activity === 'favorites' ? '回看收藏，或单独重练一道题。' : activity === 'notes' ? '按资料找出你记录的错因与关键步骤。' : '查看错题来源，补充标签和笔记，按掌握程度安排下一次练习。';
  const Icon = activity === 'favorites' ? Bookmark : activity === 'notes' ? FileText : FileQuestion;
  async function startQuestion(q: StudyQuestion) {
    setBusy(q.key); setActionError('');
    try {
      if (q.ref.engine === 'original') { const result = await originalRequest({ action: 'original-load', courseId, context: 'knowledge', questionIds: [q.ref.questionId], mode: 'practice', newRound: true }); onOpen({ section, activity: 'practice', scope: result.scope }); }
      else if (q.ref.engine === 'generated') {
        const result = await hubRequest<PracticeData>(`/api/practice?courseId=${encodeURIComponent(courseId)}&versionId=${encodeURIComponent(q.ref.versionId!)}`);
        if (!result.questions.some(question => question.id === q.ref.questionId)) throw Error('这道历史题的来源已更新，可保留笔记与收藏，请核对新来源后练习。');
        await hubRequest('/api/practice', { action: 'save', courseId, versionId: q.ref.versionId, scope: result.scope, revision: result.revision, session: { ...blankSession(), roundId: crypto.randomUUID(), ids: [q.ref.questionId], attempts: result.session?.attempts ?? [] } });
        onOpen({ section, activity: 'generated', versionId: q.ref.versionId });
      } else onOpen({ section: 'papers', activity: 'practice', materialId: q.ref.materialId, question: q.ref.questionId, legacy: true });
    } catch (e) { setActionError(e instanceof Error ? e.message : '启动失败，请重试。'); } finally { setBusy(''); }
  }
  return <section className="hub-function-surface">
    <div className="hub-activity-intro"><Icon size={23} aria-hidden="true"/><div><h2>{title}</h2><p>{guide}</p></div></div>
    {error && <p role="alert" className="modal-error">{error}<Button size="sm" onClick={refresh}>重试读取</Button></p>}
    {actionError && <p role="alert" className="modal-error">{actionError}</p>}
    {!data && !error && <p role="status">正在读取题目与学习状态…</p>}
    {data && <>
      {relevant.length > 0 && <div className="hub-collection-toolbar">
        <label className="hub-search"><Search size={17} aria-hidden="true"/><input type="search" aria-label="搜索题目、标签或笔记" placeholder="搜索题目、知识点、标签或笔记" value={query} onChange={event => setQuery(event.target.value)}/></label>
        {section === 'mistakes' && <label>练习来源<select aria-label="错题来源筛选" value={source} onChange={event => { setSource(event.target.value); setFile(''); }}>
          <option value="all">全部来源</option><option value="knowledge">知识点练习</option><option value="papers">套卷练习</option>
        </select></label>}
        {(files.size > 1 || file) && <label className="hub-question-file-filter">资料<select aria-label="按资料筛选题目" value={file} onChange={event => setFile(event.target.value)}>
          <option value="">全部资料</option>{[...files].map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select></label>}
        {showStatus && <label>巩固状态<select aria-label="巩固状态筛选" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="pending">待巩固</option><option value="consolidated">已标记巩固</option><option value="all">全部</option>
        </select></label>}
        {filtered && <Button size="sm" variant="ghost" onClick={reset}>清除筛选</Button>}
      </div>}
      {items.length > 0 ? <>
        <div className="hub-list-heading" role="status"><span>{items.length} 道题目</span></div>
        <div className="hub-question-list">{items.map(question => (
          <article key={question.key}>
            <div className="hub-question-meta"><span>{question.origin === 'ai' ? 'AI 自编' : question.origin === 'pdf' ? '原卷题号' : '原题'} · {question.topic}</span>
              <small>{question.consolidated ? '已标记巩固' : question.mistake ? question.dueAt && question.dueAt <= new Date().toISOString() ? '到期复习' : '待巩固' : question.favorite ? '已收藏' : '有复盘笔记'}</small>
            </div>
            <h3>{question.number ? `第 ${question.number} 题 · ` : ''}{question.prompt}</h3>
            <p className="hub-question-source"><FileText size={14} aria-hidden="true"/>{question.sourceName}</p>
            {activity === 'notes' && <p className="hub-note-preview">{question.note}</p>}
            {question.tags.length > 0 && <ul className="hub-question-tags" aria-label="题目标签">{question.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>}
            <QuestionStudyControls question={question.ref} editable primaryAction={<Button variant="primary" size="sm" disabled={!question.available || !!busy || study?.loading} onClick={() => void startQuestion(question)}>{busy === question.key ? <LoaderCircle size={14} className="spin"/> : <Play size={14}/>}{question.ref.engine === 'pdf' ? '回看原卷题号' : '练习这道题'}</Button>}/>
            {!question.available && <p className="hub-small-copy">当前出处不可用于练习，仍可查看收藏和笔记。</p>}
          </article>
        ))}</div>
      </> : <HubEmpty icon={section}
        title={filtered ? '没有匹配的题目' : activity === 'favorites' ? '还没有收藏题目' : activity === 'notes' ? '还没有复盘笔记' : relevant.length ? '暂时没有待巩固题' : '这里暂时没有错题'}
        text={filtered ? '试试其他关键词，或放宽来源、资料和巩固状态。' : activity === 'favorites' ? '答题时点击「收藏题目」，就能在这里回看和重练。' : activity === 'notes' ? '从错题整理打开一道题，在「标签与复盘笔记」里记下错因和关键步骤。' : relevant.length ? '可以查看之前标记为已巩固的题目。' : '答错的题目会自动汇入这里，也可以把资料中的题目加入错题集。'}
        action={filtered ? '查看全部' : activity === 'notes' ? '去整理错题' : activity === 'favorites' ? '去练习' : relevant.length ? '查看已巩固题' : section === 'mistakes' ? '导入错题资料' : '开始练习'}
        onClick={() => {
          if (filtered) { reset(); setStatus('all'); }
          else if (activity === 'notes') onOpen({ section, activity: 'organize' });
          else if (showStatus && relevant.length) setStatus('consolidated');
          else if (section === 'mistakes') onOpen({ section, activity: activity === 'favorites' ? null : 'sources' });
          else onOpen({ section, activity: section === 'papers' ? null : 'practice' });
        }}/>}
    </>}
  </section>;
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
  const [generatedRecord, setGeneratedRecord] = useState<HubRecord | null>(null);
  const [query, setQuery] = useState(''), [progress, setProgress] = useState('all'), [opening, setOpening] = useState('');
  const resultGroups=snapshot?summarizeOriginalRound(snapshot.session):null;
  const reviewIds=typeof reviewSnapshot==='string'?[resultGroups?.correctIds,resultGroups?.wrongIds,resultGroups?.pendingIds,resultGroups?.unansweredIds].find(ids=>ids?.includes(reviewSnapshot)):null;
  useEffect(()=>{
    registerBackAction?.(snapshot||generatedRecord?{label:reviewSnapshot?'返回看板':'返回练习记录',onClick:()=>{
      if(reviewSnapshot)setReviewSnapshot(false);
      else { setSnapshot(null); setGeneratedRecord(null); }
    }}:null);
    return()=>registerBackAction?.(null);
  },[snapshot,reviewSnapshot,generatedRecord,registerBackAction]);
  const records = practiceRecordsForArea(data?.records ?? [], section);
  const filtered = records.filter(record => record.title.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) && (progress === 'all' || (progress === 'closed') === record.finished));
  async function read(record: HubRecord) {
    setReadError('');
    setOpening(record.id);
    try { if(record.materialId&&data?.withheldMaterials?.includes(record.materialId))throw Error('这份资料有未交卷考试，交卷后可回看历史答案与解析。'); const history = await hubRequest<{ entries: ({ id: string; questions: OriginalQuestion[]; session: OriginalSessionState })[] }>(`/api/practice?source=original&courseId=${encodeURIComponent(courseId)}`); const entry = history.entries.find(e => e.id === record.id); if (!entry) throw Error('历史快照暂不可用，请刷新后重试。'); if (entry.session.mode === 'exam' && !entry.session.submitted) throw Error('本轮考试尚未交卷，答案与解析暂不展示。'); setReviewSnapshot(false);setSnapshot(entry); }
    catch (e) { setReadError(e instanceof Error ? e.message : '历史读取失败。'); }
    finally { setOpening(''); }
  }
  function openRecord(record: HubRecord) {
    setReadError('');
    if (record.engine === 'pdf') return onOpen({ section, activity: 'practice', legacy: true, materialId: record.materialId });
    if (record.finished || record.resumable === false) {
      if (record.engine === 'original') return read(record);
      setGeneratedRecord(record);
      return;
    }
    if (record.taskId) return onOpen({ section: record.reviewArea ?? section, activity: 'daily', task: record.taskId });
    if (record.engine === 'original') return onOpen({ section, activity: 'practice', scope: record.id });
    return onOpen({ section, activity: 'generated', scope: record.id, versionId: record.versionId, setId: record.setId });
  }
  return <div className="hub-function-surface">
    {(error || readError) && <p role="alert" className="modal-error">{error || readError}<Button size="sm" onClick={() => { setReadError(''); refresh(); }}>刷新记录</Button></p>}
    {!data && !error && <p role="status">正在读取历史记录…</p>}
    {generatedRecord && <PracticeHistory key={generatedRecord.id} courseId={courseId} recordId={generatedRecord.id}/>}
    {data && !snapshot && !generatedRecord && <>
      <header className="hub-activity-intro"><History size={23} aria-hidden="true"/><div><h2>{section === 'mistakes' ? '重练任务记录' : section === 'papers' ? '套卷记录' : '练习记录'}</h2></div></header>
      {records.length > 0 && <div className="hub-collection-toolbar">
        <label className="hub-search"><Search size={17}/><input aria-label="搜索练习记录" placeholder="搜索资料或题组名称" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <label>进度<select value={progress} onChange={event => setProgress(event.target.value)}><option value="all">全部进度</option><option value="active">进行中</option><option value="closed">已结束</option></select></label>
      </div>}
      {filtered.length ? <div className="hub-record-list">{filtered.map(record => <div key={`${record.engine}:${record.id}`}>
        <History size={19}/><div><strong>{record.title}</strong><small>{new Date(record.at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · 已答 {record.answered} / {record.total} · {record.finished ? '已结束' : record.resumable === false ? '作答已保存' : '进行中'}</small></div>
        <Button size="sm" disabled={!!opening} onClick={() => void openRecord(record)}>{opening === record.id ? '正在读取…' : record.engine === 'pdf' ? '回看原卷' : record.finished || record.resumable === false ? '回看快照' : '继续练习'}</Button>
      </div>)}</div> : records.length ? <HubEmpty icon={section} title="没有匹配的记录" text="试试其他资料名或练习进度。" action="清除筛选" onClick={() => { setQuery(''); setProgress('all'); }}/> :
        <HubEmpty icon={section} title={section === 'mistakes' ? '还没有错题重练任务记录' : '还没有练习记录'} text={section === 'mistakes' ? '在「到期重练」中开始一组错题后，可以在这里续做或回看。单题作答可在对应练习板块查看。' : '开始一次练习后，可以随时回来查看进度和保存的作答。'} action={section === 'mistakes' ? '返回错题集' : '去选择练习'} onClick={() => onOpen(section === 'mistakes' ? { section, activity: null } : { section, activity: 'practice' })}/>}
    </>}
    {snapshot&&!reviewSnapshot&&(snapshot.session.mode==='memorize'?<section className="hub-history-snapshot"><h2>本轮背题回看</h2><p>共浏览 {snapshot.session.ids.length} 题，未产生作答或成绩。</p><Button onClick={()=>setReviewSnapshot(true)}>查看题目与答案</Button></section>:<OriginalPracticeResults session={snapshot.session} questions={snapshot.questions} celebrate={false} disabled={false} restartMode={snapshot.session.mode} onRestartMode={()=>{}} onRestart={()=>{}} onReview={id=>setReviewSnapshot(id??true)} readOnly/>)}{snapshot&&reviewSnapshot&&<section className="hub-history-snapshot"><h2>当时的题目与作答</h2><p className="hub-small-copy">只读快照，保留当时的参考答案、作答与判定。</p>{snapshot.questions.filter(q=>!reviewIds||reviewIds.includes(q.id)).map(q => {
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
    })}</section>}
    {!snapshot && !generatedRecord && section === 'knowledge' && <PracticeHistory courseId={courseId}/>}
  </div>;
}
