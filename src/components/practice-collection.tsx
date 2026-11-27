'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, FileText, Play, Search } from 'lucide-react';
import type { PracticeCollection, PracticeCollectionConflict, PracticeCollectionSummary } from '@/lib/practice-collections';
import type { PracticeLocation } from '@/lib/practice-hub';
import { originalKindNames, type OriginalQuestion } from '@/lib/question-bank-types';
import { Markdown } from './markdown';
import { Button } from './ui/button';
import { hubRequest } from './practice-hub';
import { originalRequest } from './use-original-session';

type CollectionProps = { courseId: string; destination: 'knowledge' | 'mistakes'; onOpen: (location: PracticeLocation) => void | Promise<void> };
const endpoint = '/api/practice-collections';
const collectionUrl = (courseId: string, destination: CollectionProps['destination'], id?: string) => `${endpoint}?${new URLSearchParams({ courseId, destination, ...(id ? { id } : {}) })}`;

export function PracticeCollectionShelf({ courseId, destination, onOpen, empty, sourceNames }: CollectionProps & { empty: ReactNode; sourceNames: Record<string, string> }) {
  const [collections, setCollections] = useState<PracticeCollectionSummary[] | null>(null);
  const [query, setQuery] = useState(''), [source, setSource] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [conflicts, setConflicts] = useState<PracticeCollectionConflict[]>([]);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);
  const [readError, setReadError] = useState('');
  const [mergeError, setMergeError] = useState('');
  const [savedName, setSavedName] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  useEffect(() => {
    let alive = true;
    setReadError('');
    void hubRequest<{ collections: PracticeCollectionSummary[] }>(collectionUrl(courseId, destination)).then(result => {
      if (alive) setCollections(result.collections);
    }).catch((error: Error) => { if (alive) setReadError(error.message); });
    return () => { alive = false; };
  }, [courseId, destination, revision]);

  if (readError) return <div className="hub-form-actions"><p className="modal-error" role="alert">{readError}</p><Button size="sm" onClick={() => setRevision(value => value + 1)}>重试读取题组</Button></div>;
  if (!collections) return <p className="hub-small-copy" role="status">正在读取整理题组…</p>;
  if (!collections.length) return empty;

  const sourceLabels = new Map(collections.filter(item => sourceNames[item.sourceMaterialId]).map(item => [item.sourceMaterialId, sourceNames[item.sourceMaterialId]]));
  const term = query.trim().normalize('NFKC').toLocaleLowerCase();
  const filtered = !!term || !!source;
  const visible = collections.filter(item => (!source || source === item.sourceMaterialId) && (!term || `${item.name} ${sourceLabels.get(item.sourceMaterialId) ?? ''}`.normalize('NFKC').toLocaleLowerCase().includes(term)));
  const selectedSource = collections.find(collection => collection.id === selected[0])?.sourceMaterialId;
  const mergeable = new Set<string>();
  const seen = new Set<string>();
  for (const collection of collections) {
    if (seen.has(collection.sourceMaterialId)) mergeable.add(collection.sourceMaterialId);
    seen.add(collection.sourceMaterialId);
  }

  function resetSelection() {
    setSelected([]);
    setConflicts([]);
    setChoices({});
    setMergeError('');
  }

  async function merge(resolve = false) {
    if (operation.current || selected.length < 2) return;
    operation.current = true;
    setBusy(true);
    setMergeError('');
    try {
      const result = await hubRequest<{ collection: PracticeCollection } | { conflicts: PracticeCollectionConflict[] }>(endpoint, {
        courseId, destination, collectionIds: selected, ...(resolve ? { choices } : {}),
      });
      if ('conflicts' in result) {
        setConflicts(result.conflicts);
      } else {
        setCollections(items => [...(items ?? []), result.collection]);
        setSavedName(result.collection.name);
        resetSelection();
        setSelecting(false);
      }
    } catch (error) {
      setMergeError(error instanceof Error ? error.message : '合并失败，请重试。');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  return <section className="practice-collection-shelf" aria-label="整理题组">
    <div className="hub-list-heading">
      <h3>整理题组</h3>
      {mergeable.size > 0 && !selecting && <Button size="sm" onClick={() => { setSavedName(''); setSelecting(true); }}>合并题组</Button>}
    </div>
    {selecting && <p className="hub-small-copy">选择至少两份来自同一源文件的题组。合并后生成新题组，原题组保留。</p>}
    {collections.length > 3 && <div className="hub-shelf-controls">
      <label className="hub-search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="搜索整理题组" placeholder="搜索题组或原资料" value={query} onChange={event => setQuery(event.target.value)}/></label>
      {sourceLabels.size > 1 && <select aria-label="按原资料筛选题组" value={source} onChange={event => setSource(event.target.value)}><option value="">全部原资料</option>{[...sourceLabels].map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>}
      {filtered && <Button variant="ghost" size="sm" onClick={() => { setQuery(''); setSource(''); }}>清除筛选</Button>}
    </div>}
    {filtered && <p role="status" className="hub-small-copy hub-shelf-count">{visible.length ? `显示 ${visible.length} / ${collections.length} 组${selecting ? `，已选 ${selected.length} 组` : ''}` : '没有符合条件的题组。'}</p>}
    <div className="hub-file-list">{visible.map(collection => <div className="practice-collection-row" key={collection.id}>
      {selecting && <label><input type="checkbox" aria-label={`选择 ${collection.name}`} checked={selected.includes(collection.id)} disabled={busy || !mergeable.has(collection.sourceMaterialId) || !!selectedSource && selectedSource !== collection.sourceMaterialId} onChange={event => {
        setConflicts([]); setChoices({}); setMergeError('');
        setSelected(ids => event.target.checked ? [...ids, collection.id] : ids.filter(id => id !== collection.id));
      }}/></label>}
      <button className="hub-file-row" type="button" disabled={busy} onClick={() => onOpen({ section: destination, activity: 'file', collectionId: collection.id })}>
        <FileText size={20} aria-hidden="true"/><span><strong>{collection.name}</strong><small>{collection.count} 道题</small></span><ChevronRight size={17} aria-hidden="true"/>
      </button>
    </div>)}</div>
    {conflicts.length > 0 && <div className="practice-collection-conflicts">
      <h3>选择每道冲突题的版本</h3>
      {conflicts.map(({ questionId, versions }) => <fieldset key={questionId} disabled={busy}>
        <legend>第 {versions[0].question.number} 题</legend>
        {versions.map(({ collectionId, collectionName, question }) => <article key={collectionId}>
          <label><input type="radio" name={questionId} value={collectionId} checked={choices[questionId] === collectionId} onChange={() => setChoices(current => ({ ...current, [questionId]: collectionId }))}/>{collectionName}</label>
          <CollectionQuestionBody question={question}/>
          <strong>参考答案</strong><Markdown text={question.answer || '暂无'}/>
          {question.explanation && <><strong>解析</strong><Markdown text={question.explanation}/></>}
          {question.aiAlternative && <><strong>AI 参考答案与解析</strong><Markdown text={question.aiAlternative.answer}/><Markdown text={question.aiAlternative.explanation}/></>}
        </article>)}
      </fieldset>)}
    </div>}
    {selecting && <div className="hub-form-actions">
      {conflicts.length ? <Button variant="primary" disabled={busy || conflicts.some(({ questionId }) => !choices[questionId])} onClick={() => void merge(true)}>保存合并题组</Button> : <Button variant="primary" disabled={busy || selected.length < 2} onClick={() => void merge()}>合并所选题组</Button>}
      <Button disabled={busy} onClick={() => { resetSelection(); setSelecting(false); }}>取消合并</Button>
    </div>}
    {busy && <p className="hub-small-copy" role="status">正在合并题组…</p>}
    {mergeError && <p className="modal-error" role="alert">{mergeError}</p>}
    {savedName && <p className="hub-small-copy" role="status">已保存「{savedName}」。</p>}
  </section>;
}

export function PracticeCollectionFile({ courseId, destination, id, onOpen }: CollectionProps & { id: string }) {
  const [collection, setCollection] = useState<PracticeCollection | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const starting = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    let alive = true;
    setError('');
    void hubRequest<{ collection: PracticeCollection }>(collectionUrl(courseId, destination, id)).then(result => {
      if (!alive) return;
      setCollection(result.collection);
      setSelected(result.collection.questions.map(question => question.id));
    }).catch((reason: Error) => { if (alive) setError(reason.message); });
    return () => { alive = false; };
  }, [courseId, destination, id, revision]);

  async function start(mode: 'practice' | 'exam') {
    if (starting.current || !collection || !selected.length) return;
    starting.current = true;
    setBusy(true);
    setError('');
    try {
      const selectedIds = new Set(selected);
      const questionIds = collection.questions.filter(question => selectedIds.has(question.id)).map(question => question.id);
      const data = await originalRequest({ action: 'original-load', courseId, context: 'knowledge', collectionId: id, questionIds, mode, newRound: true });
      if (active.current) await onOpen({ section: destination, activity: 'practice', collectionId: id, scope: data.scope, fromFile: true });
    } catch (reason) {
      if (active.current) setError(reason instanceof Error ? reason.message : '练习准备失败，请重试。');
    } finally {
      starting.current = false;
      if (active.current) setBusy(false);
    }
  }

  if (!collection) return <div className="hub-function-surface"><p role={error ? 'alert' : 'status'}>{error || '正在读取题组…'}</p>{error && <Button onClick={() => setRevision(value => value + 1)}>重试读取</Button>}</div>;
  const allSelected = selected.length === collection.questions.length;
  return <section className="file-practice">
    <header className="file-practice-header">
      <div><h1>{collection.name}</h1><p>已选 {selected.length} / {collection.questions.length} 道题</p></div>
      <div className="file-practice-actions">
        <Button disabled={busy} onClick={() => setSelected(allSelected ? [] : collection.questions.map(question => question.id))}>{allSelected ? '取消全选' : '全选'}</Button>
        <Button disabled={busy || !selected.length} onClick={() => void start('exam')}>模拟考试</Button>
        <Button variant="primary" disabled={busy || !selected.length} onClick={() => void start('practice')}><Play size={16}/>开始练习</Button>
      </div>
    </header>
    {busy && <p className="hub-small-copy" role="status">正在准备所选题目…</p>}
    {error && <p className="file-practice-error" role="alert">{error}</p>}
    <div className="file-practice-cards">{collection.questions.map(question => <article className="file-practice-card practice-collection-question" key={question.id}>
      <label className="file-practice-card-heading"><input type="checkbox" checked={selected.includes(question.id)} disabled={busy} onChange={event => setSelected(ids => event.target.checked ? [...ids, question.id] : ids.filter(value => value !== question.id))}/><strong>第 {question.number} 题</strong><small>{originalKindNames[question.kind]}</small></label>
      <CollectionQuestionBody question={question}/>
    </article>)}</div>
  </section>;
}

function CollectionQuestionBody({ question }: { question: OriginalQuestion }) {
  return <>
    {question.context && <details><summary>共同材料</summary><Markdown text={question.context}/></details>}
    <Markdown text={question.prompt}/>
    <div className="file-practice-options">{question.options.map(option => <div key={option.label}><strong>{option.label}.</strong><Markdown text={option.text}/></div>)}</div>
  </>;
}
