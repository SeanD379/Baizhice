'use client';
import { useEffect, useRef, useState } from 'react';
import { blankSession, submitExam } from '@/lib/practice-session';
import type { PracticeData } from '@/lib/practice-store';
import { usePracticeSession } from './use-practice-session';
import { ArrowRight, BookOpen, Check, ListChecks, MoreHorizontal, RotateCw, Share2 } from 'lucide-react';
import { Button } from './ui/button';
import { Modal } from './ui/modal';
import { QuestionShare } from './question-share';
import { PracticeAnswerSheet, PracticeFontSetting, PracticeSettingSwitch, PracticeSolution, PracticeVerdictAdjustment, PracticeVerdictHeading, usePracticePreferences } from './practice-answer-ui';
import { AnswerFeedback } from './answer-feedback';
import { CaptureButton } from './notebook-context';
import { RichAnswerEditor } from './rich-answer-editor';
import { QuestionStudyControls } from './practice-study-context';
import { studyProgress } from '@/lib/study-progress';
import { sourceLocation } from '@/lib/document-labels';
import { gradeObjective } from '@/lib/practice';
import type { Reference, Version } from '@/lib/types';

const blank=blankSession;
const shareKind={choice:'single',fill:'fill',short:'short'} as const;
const kindNames={choice:'选择题',fill:'填空题',short:'简答题'};

export function PracticeWorkspace({courseId,version,data,onRead,onSource,registerLeave,onExamDraftChange}:{courseId:string;version:Version;data:PracticeData;onRead:()=>void;onSource:(ref:Reference)=>void;onExamDraftChange?:(draft:boolean)=>void;registerLeave?:(flush:(()=>Promise<boolean>)|null)=>void}) {
  const questions=data.questions;
  const {session,setSession,saveMessage,saveError,retrySave,isSaved,flush}=usePracticeSession(data,courseId,version.id);
  const leaveFlush=useRef(flush);leaveFlush.current=flush;
  useEffect(()=>{registerLeave?.(()=>leaveFlush.current());return()=>registerLeave?.(null);},[registerLeave]);
  const [kind,setKind]=useState('all');
  const [mode,setMode]=useState<'practice'|'exam'>('practice');
  const [preferences,setPreferences]=usePracticePreferences();
  const [settings,setSettings]=useState(false),[sheet,setSheet]=useState(false),[sharing,setSharing]=useState(false),[switching,setSwitching]=useState(false);
  const [expanded,setExpanded]=useState(true);
  const [autoAdvance,setAutoAdvance]=useState(false),[countdown,setCountdown]=useState(0);
  const examDraft=session.mode==='exam'&&!session.submitted;
  useEffect(()=>onExamDraftChange?.(examDraft),[examDraft,onExamDraftChange]);
  const unanswered=session.ids.filter(id=>!session.answers[id]?.trim()).length;
  const questionHeading=useRef<HTMLHeadingElement>(null);
  const current=questions.find(q=>q.id===session.ids[session.index]),result=current?session.results[current.id]:undefined;
  useEffect(()=>{if(current&&!session.finished){questionHeading.current?.focus({preventScroll:true});questionHeading.current?.closest('article')?.scrollIntoView({behavior:'instant',block:'start'});}},[current?.id,session.finished]);
  useEffect(()=>{setExpanded(preferences.autoExpand);},[current?.id,session.roundId,preferences.autoExpand]);
  useEffect(()=>{
    if(!autoAdvance||session.mode!=='practice'||!current)return;
    let active=true,timer:ReturnType<typeof setInterval>|undefined;
    void flush().then(saved=>{
      if(!active||!saved||document.hidden)return;
      let seconds=3;setCountdown(seconds);
      timer=setInterval(()=>{
        setCountdown(--seconds);
        if(seconds===0){
          clearInterval(timer);
          setAutoAdvance(false);
          setSession(s=>s.roundId===session.roundId&&s.index===session.index&&s.results[current.id]?.correct===true?{...s,index:s.index+1}:s);
        }
      },1000);
    });
    return ()=>{active=false;clearInterval(timer);};
  },[autoAdvance,current?.id,session.index,session.roundId,session.mode]);
  useEffect(()=>{
    function cancelWhenHidden(){if(document.hidden){setAutoAdvance(false);setCountdown(0);}}
    document.addEventListener('visibilitychange',cancelWhenHidden);
    return ()=>document.removeEventListener('visibilitychange',cancelWhenHidden);
  },[]);
  const chosen=questions.filter(q=>kind==='all'||q.kind===kind);
  const progress=studyProgress(session,questions.map(q=>q.id),Date.now());
  const lastByQuestion=new Map(progress.recent.map(a=>[a.id,a]));
  const wrong=questions.filter(q=>lastByQuestion.get(q.id)?.correct===false);
  function start(ids:string[],selectedMode:'practice'|'exam'='practice'){setSession(s=>({...blank(),roundId:crypto.randomUUID(),ids,mode:selectedMode,attempts:s.attempts}));}
  function stopAdvance(){setAutoAdvance(false);setCountdown(0);}
  function assess(correct:boolean|null,answer?:string){
    if(!current)return;
    const response=answer??session.answers[current.id]??'';
    setSession(s=>{
      const attempts=[...s.attempts];
      if(s.results[current.id]?.correct!=null){
        const previous=attempts.findLastIndex(attempt=>attempt.id===current.id);
        if(previous>=0)attempts.splice(previous,1);
      }
      if(correct!==null)attempts.push({id:current.id,correct,at:new Date().toISOString()});
      return {...s,answers:{...s.answers,[current.id]:response},results:{...s.results,[current.id]:{answer:response,correct}},attempts:attempts.slice(-200)};
    });
    if(correct&&preferences.autoNext&&session.mode==='practice'&&session.index+1<session.ids.length)setAutoAdvance(true);
  }
  function submit(){if(!current)return;const answer=session.answers[current.id]??'';const correct=gradeObjective(current,answer);if(correct===null)setSession(s=>({...s,results:{...s.results,[current.id]:{answer,correct:null}}}));else assess(correct);}
  function move(index:number){stopAdvance();setSession(s=>({...s,index}));}
  function next(){
    stopAdvance();
    setSession(s=>{
      if(s.index+1<s.ids.length)return {...s,index:s.index+1};
      const pending=s.ids.findIndex(id=>s.results[id]?.correct==null);
      return pending<0?{...s,finished:true}:{...s,index:pending};
    });
  }
  async function switchToExam(){
    if(switching||session.mode!=='practice'||session.finished)return;
    stopAdvance();setSwitching(true);
    try {
      if(!await flush())return;
      setSession(s=>({...s,roundId:crypto.randomUUID(),mode:'exam',submitted:false,results:{}}));
      setSettings(false);
    } finally {setSwitching(false);}
  }
  const canSelfAssess=!!result&&!!current&&gradeObjective(current,result.answer)===null;
  const feedbackVisible=!examDraft&&!!result;
  const sourceLabel=data.set?'AI 自编':'资料提供';
  return <div className="practice-workspace"><div className="practice-heading"><span>知识点巩固</span><Button variant="ghost" onClick={onRead}><BookOpen size={16}/>阅读复习材料</Button></div>
    {!questions.length?<div className="empty-state"><div className="empty-icon"><ListChecks size={30}/></div><h3>先准备有出处的复习材料</h3><p>核对复习材料后可生成练习，新题需先在上方核对题目与答案。<br/>已排除、待解析或缺少依据的资料不会出题。</p><Button variant="primary" onClick={onRead}>准备复习材料<ArrowRight size={16}/></Button></div>:<>
      {saveError&&<div className="modal-error" role="alert"><p>{saveError} 本页答案仍保留；重试不会覆盖其他页面的新记录。</p><Button onClick={()=>void retrySave()}>重试保存</Button></div>}{(!session.ids.length||session.finished)&&<div className="practice-meta"><span>材料版本 {version.number} · {questions.length} 道可用题</span><span role="status">{saveError||saveMessage}</span></div>}
      {!session.ids.length||session.finished?<div className="practice-start-grid"><section className="home-card practice-launch"><span className="practice-launch-icon"><ListChecks size={24}/></span><span className="banner-kicker">{session.finished?'本组练习完成':'准备开始'}</span><h2>{session.finished?'这一组已完成':'专注做完这一组题'}</h2>{session.finished&&<div className="practice-score"><strong>{session.ids.filter(id=>session.results[id]?.correct===true).length} / {session.ids.length}</strong><span>本组答对或自评覆盖要点 · 不代表掌握程度</span></div>}<p>一次专注一题，答完再看解析与出处。</p><label className="practice-filter">练习题型<select value={kind} onChange={e=>setKind(e.target.value)}><option value="all">混合练习</option><option value="choice">选择题</option><option value="fill">填空题</option><option value="short">简答题</option></select></label><label className="practice-filter">作答模式<select value={mode} onChange={e=>setMode(e.target.value as 'practice'|'exam')}><option value="practice">练习 · 逐题反馈</option><option value="exam">考试 · 整组交卷后反馈</option></select></label>{session.finished&&wrong.length>0&&<Button disabled={!isSaved||!!saveError} onClick={()=>start(wrong.map(q=>q.id))}><RotateCw size={16}/>重练待巩固的 {wrong.length} 题</Button>}<Button variant="primary" disabled={!chosen.length||!isSaved||!!saveError} onClick={()=>start(chosen.map(q=>q.id),mode)}>开始 {chosen.length} 题{mode==='exam'?'考试':'练习'}<ArrowRight size={16}/></Button></section>{(session.attempts.length>0||progress.due.length>0||wrong.length>0)&&<details className="home-card practice-review-summary"><summary>复习安排与作答记录 <span>{progress.due.length?`到期 ${progress.due.length} 题`:'查看'}</span></summary><div className="practice-review-content"><h2>到期复习 · {progress.due.length} 题</h2><p className="small muted">最近一次需巩固后 1 天、答对或自评覆盖要点后 3 天提醒。这是复习安排，不代表掌握程度。</p>{progress.due.length?<><ul className="weak-topics">{progress.due.map(a=><li key={a.id}><span>{questions.find(q=>q.id===a.id)?.topic}</span><small>到期复习</small></li>)}</ul><Button disabled={!isSaved||!!saveError} onClick={()=>start(progress.due.map(a=>a.id))}><RotateCw size={16}/>开始到期复习</Button></>:<p>{progress.reviews.length?`下次复习：${new Date(progress.reviews[0].dueAt).toLocaleString('zh-CN')}`:'完成作答或自评后，会安排复习。'}</p>}<h2>待巩固知识点</h2>{wrong.length?<><p>以下题目最近一次回答错误或自评未覆盖要点。</p><ul className="weak-topics">{wrong.map(q=><li key={q.id}><span>{q.topic}</span><small>{kindNames[q.kind]}</small></li>)}</ul><Button disabled={!isSaved||!!saveError} onClick={()=>start(wrong.map(q=>q.id))}><RotateCw size={16}/>重练这 {wrong.length} 题</Button></>:<p>完成练习后，需要再学的内容会出现在这里。尚未练习的知识点不会被计入作答记录。</p>}<div className="practice-history"><h3>最近的作答记录</h3>{session.attempts.length?session.attempts.slice(-5).reverse().map((a,i)=><p key={i}><span>{questions.find(q=>q.id===a.id)?.topic??'历史知识点'}</span><b>{a.correct?'答对 / 自评覆盖要点':'需要巩固'}</b></p>):<p>还没有作答记录，从上方开始。</p>}</div></div></details>}</div>:current?<article className={`practice-paper original-paper generated-answer-board practice-font-${preferences.font}`}>
        <span className="sr-only" role="status">{saveMessage}</span>
        <div className="practice-paper-meta">
          <span>{session.mode==='exam'?(session.submitted?'考试已交卷 · ':'考试作答 · '):''}{kindNames[current.kind]} · {current.topic}</span>
          <div className="original-paper-tools">
            <QuestionStudyControls question={{engine:'generated',questionId:current.id,versionId:version.id,...(data.set?{setId:data.set.id}:{})}}/>
            <Button variant="ghost" size="sm" aria-label="打开答题卡" onClick={()=>{stopAdvance();setSheet(true);}}><ListChecks size={17}/>答题卡</Button>
            <Button variant="ghost" size="sm" aria-label="更多设置" onClick={()=>{stopAdvance();setSettings(true);}}><MoreHorizontal size={17}/>更多</Button>
          </div>
        </div>
        <div className="original-question-heading"><h2 ref={questionHeading} tabIndex={-1}>{current.prompt}</h2><Button variant="ghost" size="icon" aria-label="分享本题" title="分享本题" onClick={()=>{stopAdvance();setSharing(true);}}><Share2 size={16} aria-hidden="true"/></Button></div>
        {current.kind==='choice'?<fieldset className="answer-options" disabled={!!result}><legend className="sr-only">选择你的答案</legend>{current.options?.map((option,i)=><label key={option} className={session.answers[current.id]===option?'option-selected':''}><input type="radio" name={current.id} value={option} checked={session.answers[current.id]===option} onChange={()=>{if(examDraft)setSession(s=>({...s,answers:{...s.answers,[current.id]:option}}));else assess(gradeObjective(current,option)===true,option);}}/><span>{String.fromCharCode(65+i)}</span>{option}</label>)}</fieldset>:<div className="written-answer"><label htmlFor="practice-answer">{current.kind==='fill'?'填写答案（文字、数值或分数）':'写下你的推理过程'}</label>{current.kind==='fill'?<input id="practice-answer" value={session.answers[current.id]??''} maxLength={100} disabled={!!result} placeholder="例如：1/2 或 0.500" onChange={e=>setSession(s=>({...s,answers:{...s.answers,[current.id]:e.target.value}}))}/>:<RichAnswerEditor key={current.id} id="practice-answer" value={session.answers[current.id]??''} disabled={!!result} onChange={value=>setSession(s=>({...s,answers:{...s.answers,[current.id]:value}}))}/>}</div>}
        {feedbackVisible?<section className="practice-feedback original-round-feedback" aria-live="polite">
          <PracticeVerdictHeading correct={result.correct}/>
          <div className="original-feedback-content">
            <PracticeSolution answer={current.answer} explanation={current.explanation} answerOrigin={sourceLabel} response={result.answer} showExplanation={expanded}/>
            {expanded&&!!current.criteria?.length&&<ul>{current.criteria.map(c=><li key={c}>{c}</li>)}</ul>}
            <div className="original-feedback-tools">
              <div className="original-feedback-source-actions">
                <Button variant="ghost" size="sm" onClick={()=>{stopAdvance();onSource(current.reference);}}><BookOpen size={15}/>查看依据 · {sourceLocation(current.reference.name,current.reference.page)}</Button>
                <CaptureButton title={current.topic+' · 练习复盘'} body={[current.prompt,'我的作答：'+result.answer,'参考答案：'+current.answer,current.explanation].join('\n\n')} origin={{kind:'practice',label:'练习复盘',questionId:current.id,refs:[current.reference]}}/>
                <Button variant="ghost" size="sm" aria-expanded={expanded} onClick={()=>{stopAdvance();setExpanded(value=>!value);}}>{expanded?'收起解析':'展开解析'}</Button>
              </div>
              {canSelfAssess&&result.correct!==null&&<PracticeVerdictAdjustment key={current.id} onToggle={stopAdvance}>{close=><div className="self-assess original-actions">
                <Button aria-pressed={result.correct===true} onClick={()=>{close();assess(true);}}>我答对了</Button>
                <Button aria-pressed={result.correct===false} onClick={()=>{close();assess(false);}}>还需练习</Button>
                <Button onClick={()=>{close();assess(null);}}>暂不确定</Button>
              </div>}</PracticeVerdictAdjustment>}
            </div>
            {result.correct===null&&<div className="self-assess"><Button onClick={()=>assess(false)}>尚未覆盖要点，加入待巩固</Button><Button variant="primary" onClick={()=>assess(true)}><Check size={15}/>已符合参考答案或要点</Button></div>}
          </div>
        </section>:<p className="answer-hint">{examDraft?'整组交卷前隐藏答案与解析。所有题目填写后可交卷。':current.kind==='choice'&&!session.answers[current.id]?'选择后立即判定。':'确认后显示参考答案与出处。'}</p>}
        {feedbackVisible&&<AnswerFeedback courseId={courseId} versionId={version.id} setId={data.set?.id??null} questionId={current.id} answer={result.answer} configured={data.configured} isSaved={isSaved}/>}
        <footer className="original-navigation">
          <div className="original-navigation-pages"><Button disabled={session.index===0||!!saveError} onClick={()=>move(session.index-1)}>上一题</Button>
            {examDraft&&<Button disabled={session.index===session.ids.length-1||!!saveError} onClick={()=>move(session.index+1)}>下一题</Button>}
          </div>
          {countdown>0&&<div className="original-countdown" role="status"><span>{countdown} 秒后下一题</span><Button size="sm" onClick={stopAdvance}>停留本题</Button></div>}
          {examDraft?<div className="exam-actions"><span role="status">{unanswered?`还有 ${unanswered} 题未填写`:'所有题目已填写，可以交卷'}</span><Button variant="primary" disabled={!!unanswered||!!saveError} onClick={()=>setSession(s=>submitExam(s,questions,new Date().toISOString()))}>整组交卷并查看解析</Button></div>:result?<Button variant="primary" disabled={result.correct===null||!!saveError} onClick={next}>{session.index+1===session.ids.length?(session.ids.every(id=>session.results[id]?.correct!=null)?'查看本组结果':'继续未完成题'):'下一题'}<ArrowRight size={16}/></Button>:<Button variant="primary" disabled={!session.answers[current.id]?.trim()||!!saveError} onClick={submit}>{current.kind==='short'?'提交并对照要点':'确认答案'}<ArrowRight size={16}/></Button>}
        </footer>
        <PracticeAnswerSheet open={sheet} onOpenChange={setSheet} index={session.index} onSelect={move} disabled={!!saveError} items={session.ids.map((id,index)=>({id,number:index+1,answered:!!session.answers[id]?.trim(),correct:examDraft?undefined:session.results[id]?.correct}))}/>
        <Modal open={settings} onOpenChange={setSettings} title="更多设置">
          <div className="practice-settings">
            {session.mode==='practice'&&<div className="practice-setting-section practice-mode-section"><label className="practice-setting-mode">本轮模式<select aria-label="本轮模式" value="practice" disabled={switching||!!saveError} onChange={()=>void switchToExam()}><option value="practice">练习 · 即时反馈</option><option value="exam">模拟考试 · 交卷后反馈</option></select></label></div>}
            <PracticeFontSetting value={preferences.font} onChange={font=>setPreferences(p=>({...p,font}))}/>
            <section className="practice-setting-section"><h3>作答偏好</h3><div className="practice-setting-switches">
              <PracticeSettingSwitch label="自动展开解析" hint={examDraft?'模拟考试交卷后可用':'关闭后可手动展开解析'} checked={preferences.autoExpand} disabled={examDraft} onChange={autoExpand=>setPreferences(p=>({...p,autoExpand}))}/>
              <PracticeSettingSwitch label="答对自动下一题" hint={session.mode==='exam'?'练习模式可用':'保存后倒计时 3 秒，可选择停留'} checked={preferences.autoNext} disabled={session.mode==='exam'} onChange={autoNext=>setPreferences(p=>({...p,autoNext}))}/>
            </div></section>
          </div>
        </Modal>
        <QuestionShare key={current.id} open={sharing} onOpenChange={setSharing} hideAnswers={!feedbackVisible} question={{
          id:current.id,kind:shareKind[current.kind],origin:'original',sourceLabel,number:String(session.index+1),prompt:current.prompt,context:'',
          options:(current.options??[]).map((text,index)=>({text,label:String.fromCharCode(65+index)})),answer:current.answer,
          explanation:current.explanation,answerSource:data.set?'ai':'original',criteria:current.criteria??[],warnings:[]
        }}/>
      </article>:<div className="empty-state"><h3>本题的资料范围已变化</h3><Button onClick={()=>setSession(blank())}>重新选择练习</Button></div>}
    </>}
    <details className="practice-boundary"><summary>题目来源与判定方式</summary><p>{data.set?'AI 自编练习已由你核对。选择题按规则核对；填空不匹配及简答按参考答案自评。可选 AI 反馈不改变判定。':'题目来自本课程的原始演示资料。客观题按规则核对；简答题按要点自评。'}</p></details>
  </div>;
}
