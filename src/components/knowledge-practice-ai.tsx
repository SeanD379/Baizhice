'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, FileText, LoaderCircle, Sparkles } from 'lucide-react';
import { withBasePath } from '@/lib/base-path';
import { sourceLocation } from '@/lib/document-labels';
import { sourceBlocks, type KnowledgePage, type NotebookData, type NotebookOrigin } from '@/lib/notebook';
import { practiceLocation, type PracticeLocation } from '@/lib/practice-hub';
import { originalKindNames, type QuestionBankData } from '@/lib/question-bank-types';
import { workspaceSessionStorage } from '@/lib/workspace-storage';
import type { KnowledgePracticePreferences } from '@/lib/knowledge-practice-store';
import type { Folder, Material, Reference } from '@/lib/types';
import { hubRequest, HubEmpty, useHubSummary } from './practice-hub';
import { usePracticeSources } from './practice-source-filters';
import { originalRequest } from './use-original-session';
import { Markdown } from './markdown';
import { Button } from './ui/button';
import { Modal } from './ui/modal';
import styles from './knowledge-practice-ai.module.css';

type BankResult = { banks: QuestionBankData[]; configured: boolean; guest?: boolean };
type Props = {
  courseId: string; materials: Material[]; folders?: Folder[]; initialMaterialId?: string; hasLegacyVersion: boolean;
  onOpen: (location: PracticeLocation) => void | Promise<void>; onSource: (reference: Reference) => void;
};

export function KnowledgePracticeAi({ courseId, materials, folders, initialMaterialId, hasLegacyVersion, onOpen, onSource }: Props) {
  const [bankData, setBankData] = useState<BankResult | null>(null);
  const [notebook, setNotebook] = useState<NotebookData | null>(null);
  const [revision, setRevision] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [materialId, setMaterialId] = useState(initialMaterialId ?? '');
  const [pageIds, setPageIds] = useState<string[]>([]);
  const [count, setCount] = useState(3);
  const [preferences, setPreferences] = useState<KnowledgePracticePreferences>({});
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState<'generate' | 'start' | null>(null);
  const [actionError, setActionError] = useState('');
  const [resultIds, setResultIds] = useState<string[] | null>(null);
  const [omitted, setOmitted] = useState<string[]>([]);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const focusResultOnClose = useRef(false);
  const sourceStorageKey = `lms.knowledge-practice-ai:${courseId}:source`;
  const summary = useHubSummary(courseId, 'knowledge');
  const protection = summary.data?.withheldMaterials;
  const loading = !loadError && !summary.error && (!notebook || !bankData || !summary.data);

  useEffect(() => {
    if (initialMaterialId) return;
    try { setMaterialId(workspaceSessionStorage.getItem(sourceStorageKey) ?? ''); } catch { /* The source can still be selected without browser storage. */ }
  }, [initialMaterialId, sourceStorageKey]);
  useEffect(() => {
    let alive = true;
    setLoadError('');
    const course = encodeURIComponent(courseId);
    void Promise.all([hubRequest<BankResult>(`/api/question-banks?courseId=${course}`), hubRequest<NotebookData>(`/api/notebooks/${course}`)])
      .then(([banks, notebookData]) => { if (alive) { setBankData(banks); setNotebook(notebookData); } })
      .catch((error: unknown) => { if (alive) setLoadError(error instanceof Error ? error.message : '读取资料失败，请重试。'); });
    return () => { alive = false; };
  }, [courseId, revision]);
  const pagesByFile = new Map<string, KnowledgePage[]>();
  for (const page of notebook?.document.pages ?? []) {
    const origins = sourceBlocks(page.doc).map(block => block.attrs?.origin as NotebookOrigin);
    const fileIds = new Set(origins.flatMap(origin => origin.refs.map(ref => ref.materialId)));
    for (const fileId of fileIds) {
      if (origins.some(origin => origin.needsReview && origin.refs.some(ref => ref.materialId === fileId))) continue;
      const pages = pagesByFile.get(fileId);
      if (pages) pages.push(page);
      else pagesByFile.set(fileId, [page]);
    }
  }
  const eligible = materials.filter(material => !material.excluded && !material.conflictResolution && !['review', 'conflict'].includes(material.status) && pagesByFile.has(material.id));
  const sources = usePracticeSources(eligible, folders, !!busy);
  const material = eligible.find(item => item.id === materialId) ?? (eligible.length === 1 ? eligible[0] : undefined);
  const pages = material ? pagesByFile.get(material.id) ?? [] : [];
  const selectedPages = pages.filter(page => pageIds.includes(page.id));
  const bank = bankData?.banks.find(item => !item.stale && item.materialId === material?.id);
  const blocked = !Array.isArray(protection) || !!material && protection.includes(material.id);
  const failed = loadError || summary.error;
  const candidates = bank?.questions.filter(question => question.knowledgeSource && !question.knowledgeSourceStale && question.origin === 'variant') ?? [];
  const latest = candidates.at(-1);
  const batchPrefix = latest?.id.split(':').slice(0, 2).join(':');
  const results = blocked ? [] : candidates.filter(question => resultIds ? resultIds.includes(question.id) : batchPrefix && question.id.startsWith(`${batchPrefix}:`));
  const chosen = results.filter(question => !omitted.includes(question.id));
  const pending = chosen.filter(question => question.practiceReview === 'pending');
  const canGenerate = !!material && !!selectedPages.length && !!bankData?.configured && !blocked && !busy && !loading && !failed;
  const canStart = !!bank && !!chosen.length && !blocked && !busy && !loading && !failed;

  function reload() { setRevision(value => value + 1); summary.refresh(); }
  function selectMaterial(id: string) {
    setMaterialId(id); setPageIds([]); setResultIds(null); setOmitted([]); setActionError('');
    try { workspaceSessionStorage.setItem(sourceStorageKey, id); } catch { /* The current selection still works. */ }
  }
  function updateBank(next: QuestionBankData) {
    setBankData(current => current && { ...current, banks: [...current.banks.filter(item => item.materialId !== next.materialId), next] });
  }
  async function generate() {
    if (!canGenerate || !material) return;
    setBusy('generate'); setActionError('');
    try {
      const result = await hubRequest<{ bank: QuestionBankData; questionIds: string[] }>('/api/question-banks', {
        action: 'generate-knowledge', courseId, materialId: material.id, pageIds: selectedPages.map(page => page.id), count, preferences, confirmed: true,
      });
      focusResultOnClose.current = true;
      updateBank(result.bank); setResultIds(result.questionIds); setOmitted([]); setConsent(false);
    } catch (error) { setActionError(error instanceof Error ? error.message : '出题失败，请重试。'); }
    finally { setBusy(null); }
  }
  async function start() {
    if (!canStart || !bank) return;
    setBusy('start'); setActionError('');
    try {
      if (pending.length) {
        const result = await hubRequest<{ bank: QuestionBankData }>('/api/question-banks', {
          action: 'review-knowledge', courseId, bankId: bank.id, revision: bank.revision, questionIds: pending.map(question => question.id),
        });
        updateBank(result.bank);
      }
      const result = await originalRequest({ action: 'original-load', courseId, context: 'knowledge', questionIds: chosen.map(question => question.id), mode: 'practice', newRound: true, readyOnly: true });
      await onOpen({ section: 'knowledge', activity: 'practice', scope: result.scope });
    } catch (error) { setActionError(error instanceof Error ? error.message : '练习暂时无法启动，请重试。'); }
    finally { setBusy(null); }
  }

  return <div className={`hub-function-surface ${styles.workspace}`}>
    <header className="hub-activity-intro"><Sparkles size={24} aria-hidden="true"/><div>
      <h2>按知识点出题</h2><p>选定资料和知识点，按题型、难度与练习重点生成新题。</p>
    </div></header>
    {failed && <div className={styles.notice} role="alert"><span>{failed}</span><Button size="sm" onClick={reload}>重新读取</Button></div>}
    {loading && <p role="status" className={styles.notice}>正在读取已核对的知识点…</p>}
    {!loading && !failed && bankData?.guest && <div className={styles.notice}><p>AI 出题需要登录账号。游客可以继续练习已有题目。</p>
      <a className="btn btn-primary btn-sm" href={withBasePath(`/login?next=${encodeURIComponent(practiceLocation(courseId, { section: 'knowledge', activity: 'ai' }))}`)}>登录 / 注册<ArrowRight size={14}/></a></div>}
    {!loading && !failed && bankData && !bankData.configured && !bankData.guest && <p className={styles.notice}>AI 出题服务暂未启用。可以先核对知识点或练习已有题目。</p>}
    {!loading && !failed && (eligible.length === 0
      ? <HubEmpty icon="knowledge" title="先准备已核对的知识点" text="把资料整理进活页笔记，再核对知识点和原文出处。" action="选择资料" onClick={() => void onOpen({ section: 'knowledge', activity: 'sources' })}/>
      : <>
        <form className={styles.form} onSubmit={event => { event.preventDefault(); if (canGenerate) { setActionError(''); setConsent(true); } }}>
          <section className={styles.range} aria-label="出题范围">
            <h3>出题范围</h3>
            {sources.controls}
            <label className={styles.field}>来源资料<select value={material?.id ?? ''} disabled={!!busy} onChange={event => selectMaterial(event.target.value)}><option value="" disabled>请选择来源资料</option>{sources.optionsFor(material?.id ?? '')}</select></label>
            {material && <fieldset className={styles.topics}><legend>知识点 · 已选 {selectedPages.length} / 12</legend>
              <div>{pages.map(page => <label key={page.id}><input type="checkbox" checked={pageIds.includes(page.id)} disabled={!!busy || !pageIds.includes(page.id) && selectedPages.length >= 12}
                onChange={event => setPageIds(ids => event.target.checked ? [...ids, page.id] : ids.filter(id => id !== page.id))}/>
                <span>{page.title}<small>{notebook?.document.chapters.find(chapter => chapter.id === page.chapterId)?.title ?? '未分章'}</small></span>
              </label>)}</div>
            </fieldset>}
          </section>
          <section className={styles.requirements} aria-label="出题要求">
            <h3>出题要求</h3>
            <div className={styles.options}>
              <label className={styles.field}>题型<select value={preferences.kind ?? ''} disabled={!!busy} onChange={event => setPreferences(value => ({ ...value, kind: (event.target.value || undefined) as KnowledgePracticePreferences['kind'] }))}><option value="">不限题型</option><option value="choice">单项选择</option><option value="fill">填空</option><option value="short">简答</option></select></label>
              <label className={styles.field}>难度<select value={preferences.difficulty ?? ''} disabled={!!busy} onChange={event => setPreferences(value => ({ ...value, difficulty: (event.target.value || undefined) as KnowledgePracticePreferences['difficulty'] }))}><option value="">由 AI 按资料判断</option><option value="foundation">基础理解</option><option value="application">情境应用</option><option value="reasoning">综合推理</option></select></label>
              <label className={styles.field}>题量上限<select value={count} disabled={!!busy} onChange={event => setCount(Number(event.target.value))}>{[1, 2, 3, 4, 5].map(number => <option value={number} key={number}>{number} 道</option>)}</select></label>
            </div>
            <label className={styles.field}>练习重点（选填）<textarea value={preferences.focus ?? ''} disabled={!!busy} onChange={event => setPreferences(value => ({ ...value, focus: event.target.value }))} maxLength={160} rows={3} placeholder="例如：辨析容易混淆的概念，或练习课文里的例句。"/></label>
            {material && blocked && <p role="status">这份资料的考试尚未交卷，或考试状态暂时无法读取。交卷后可出题，也可以更换资料。</p>}
            <Button ref={generateButton} variant="primary" type="submit" disabled={!canGenerate}><Sparkles size={16}/>生成待核对题目</Button>
            {!selectedPages.length && <small>先选择至少一个知识点。</small>}
          </section>
        </form>
        {actionError && !consent && <div className={styles.notice} role="alert"><span>{actionError}</span><Button size="sm" onClick={reload}>刷新题目</Button></div>}
        {!!results.length && <section className={styles.results} aria-labelledby="knowledge-ai-results">
          <header><div><h3 id="knowledge-ai-results" ref={resultHeading} tabIndex={-1}>{resultIds ? '本次出题' : '最近一次出题'} · {results.length} 道</h3><p>对照原文核对答案和解析。可取消选择不合适的题。</p></div>
            <Button variant="primary" disabled={!canStart} onClick={() => void start()}>{busy === 'start' && <LoaderCircle className="spin" size={15}/>}
              {pending.length ? `已核对，练习 ${chosen.length} 道` : `开始练习 ${chosen.length} 道`}<ArrowRight size={15}/>
            </Button>
          </header>
          {results.map((question, index) => <article key={question.id}>
            <label><input type="checkbox" checked={!omitted.includes(question.id)} disabled={!!busy} onChange={event => setOmitted(ids => event.target.checked ? ids.filter(id => id !== question.id) : [...ids, question.id])}/>
              <strong>第 {index + 1} 题 · {originalKindNames[question.kind]}</strong><span>{question.practiceReview === 'pending' ? '待核对' : '已核对'}</span>
            </label>
            <Markdown text={question.prompt}/>
            {!!question.options.length && <ul>{question.options.map(option => <li key={option.label}>{option.label}. {option.text}</li>)}</ul>}
            <details open={question.practiceReview === 'pending'}><summary>参考答案、解析与出处</summary>
              <p><b>参考答案</b></p><Markdown text={question.answer}/>
              <p><b>解析</b></p><Markdown text={question.explanation}/>
              {!!question.criteria.length && <ul>{question.criteria.map((criterion, i) => <li key={i}>{criterion}</li>)}</ul>}
              {question.sources.map((source, i) => <div key={i}><Button variant="ghost" size="sm" onClick={() => onSource({ ...source, materialId: question.materialId })}><FileText size={14}/>{source.name} · {sourceLocation(source.name, source.page)}</Button><blockquote>{source.snippet}</blockquote></div>)}
            </details>
          </article>)}
          <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => onOpen({ section: 'knowledge', activity: 'file', materialId: material?.id })}>查看该资料的收录题目<ArrowRight size={14}/></Button>
        </section>}
      </>)}
    {hasLegacyVersion && <Button variant="ghost" onClick={() => onOpen({ section: 'knowledge', activity: 'generated' })}><BookOpen size={15}/>查看复习材料中的旧题组</Button>}
    <Modal open={consent} onOpenChange={open => { if (!busy) setConsent(open); }} title="确认出题"
      description="所选知识点正文、出处摘录和出题要求将发送给 AI 助手。" error={actionError}
      onCloseAutoFocus={event => {
        event.preventDefault();
        (focusResultOnClose.current ? resultHeading.current : generateButton.current)?.focus();
        focusResultOnClose.current = false;
      }}>
      <p>{material?.name} · {selectedPages.length} 个知识点 · 最多 {count} 道</p>
      {busy === 'generate' && <p role="status"><LoaderCircle className="spin" size={15}/>正在出题并校验原文出处…</p>}
      <div className="modal-footer"><Button disabled={!!busy} onClick={() => setConsent(false)}>取消</Button><Button variant="primary" disabled={!canGenerate} onClick={() => void generate()}>同意发送并生成</Button></div>
    </Modal>
  </div>;
}
