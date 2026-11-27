'use client';
import { withBasePath } from '@/lib/base-path';
import { workspaceFetch } from '@/lib/workspace-storage';
import { useCallback, useEffect, useState } from 'react';
import { Button } from './ui/button';
import { Markdown } from './markdown';
import { PracticeSolution, PracticeVerdictHeading } from './practice-answer-ui';
import { sourceLocation } from '@/lib/document-labels';
import type { PracticeHistoryData } from '@/lib/practice-history';

export function PracticeHistory({courseId,recordId}:{courseId:string;recordId?:string}) {
  const [data,setData]=useState<PracticeHistoryData|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const url=withBasePath(`/api/practice/history?courseId=${encodeURIComponent(courseId)}`);
  const load=useCallback(async()=>{
    setBusy(true);setError('');
    try {const response=await workspaceFetch(url,{cache:'no-store'});const result=await response.json();if(!response.ok)throw new Error(result.error);setData(result);}
    catch(e){setError(e instanceof Error?e.message:'读取历史失败，请重试。');}finally{setBusy(false);}
  },[url]);
  useEffect(()=>{if(recordId)void load();},[load,recordId]);
  const entries=data?.entries.filter(entry=>!recordId||entry.id===recordId||!entry.archived&&entry.session?.id===recordId);
  const content=<>
    {!recordId&&<><p>可回看保存的题目、参考答案、作答判定和引用摘录。</p><Button disabled={busy} onClick={()=>void load()}>刷新历史</Button>{' '}<a href={`${url}&format=markdown`} download>导出 Markdown</a></>}
    {busy&&<p role="status">正在读取历史…</p>}{error&&<p role="alert">{error}</p>}
    {recordId&&error&&<Button disabled={busy} onClick={()=>void load()}>重新读取</Button>}
    {entries&&!entries.length&&<p>{recordId?'这条作答快照暂不可用。':'本课程还没有保存的题组或作答记录。'}</p>}
    {entries?.map(entry=><details className="generation-page" key={entry.id} open={recordId?true:undefined}><summary>材料版本 {entry.version.number} · {entry.model?'AI 助手生成':'历史作答'} · {new Date(entry.session?.updatedAt??entry.createdAt).toLocaleString()}</summary>
      {entry.archived&&<p>已归档轮次 · 开始重练前保存的完整答案</p>}
      {entry.withheld?<p>本版本有未交卷自测，交卷后可回看题目、参考答案与完整历史。</p>:<>
      <p>{entry.reviewed===null?'无独立题组核对记录':entry.reviewed?'题组已核对':'题组未核对'} · {entry.session?entry.session.state.finished?'本组已完成':'草稿或未完成':'尚无保存作答'}</p>
      {entry.snapshot!=='saved'&&<p>{entry.snapshot==='reconstructed'?'演示题由历史材料重建，已与原题目范围哈希匹配。':'原题目快照缺失，以下只展示保存的作答和判定，不套用当前题目。'}</p>}
      {entry.questions.map(q=>{
        const state=entry.session?.state,result=state?.results[q.id];
        return <section key={q.id}><h3>{q.prompt}</h3>{q.options&&<ul>{q.options.map(o=><li key={o}>{o}</li>)}</ul>}
          <div className="practice-feedback original-round-feedback">
            <PracticeVerdictHeading correct={result?.correct} reference={!result}/>
            <div className="original-feedback-content">
              <PracticeSolution responseLabel="当时的作答" response={state?.answers[q.id]} answer={q.answer} explanation={q.explanation} showExplanation/>
              {q.criteria&&<ul>{q.criteria.map(c=><li key={c}>{c}</li>)}</ul>}
              <p>{q.reference.name} · {sourceLocation(q.reference.name,q.reference.page)}</p><blockquote>{q.reference.snippet}</blockquote>
            </div>
          </div>
        </section>;
      })}
      {entry.session&&<>{Object.entries(entry.session.state.answers).filter(([id])=>!entry.questions.some(q=>q.id===id)).map(([id,answer])=>
        <section key={id}><h3>{id}</h3><div className="practice-feedback original-round-feedback"><PracticeVerdictHeading correct={entry.session!.state.results[id]?.correct}/><div className="original-feedback-content"><Markdown text={answer}/></div></div></section>
      )}<h3>保留的尝试记录</h3><ul>{entry.session.state.attempts.map((a,i)=><li key={i}>{a.at} · {entry.questions.find(q=>q.id===a.id)?.topic??a.id} · {a.correct?'正确':'错误'}</li>)}</ul></>}
      <details><summary>当时的复习材料 · 版本 {entry.version.number}</summary>{entry.version.sections.map(s=><section key={s.id}><h3>{s.title}</h3><Markdown text={s.body}/>{s.refs.map((r,i)=><blockquote key={i}>{r.name} · {sourceLocation(r.name,r.page)}：{r.snippet}</blockquote>)}</section>)}</details>
    </>}</details>)}
  </>;
  return recordId?<section className="home-card practice-history-review"><h2>本轮题组与作答</h2>{content}</section>:
    <details className="home-card practice-history-review" onToggle={e=>{if(e.currentTarget.open)void load();}}><summary>历史题组与作答（只读）</summary>{content}</details>;
}
