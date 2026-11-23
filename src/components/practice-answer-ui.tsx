'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Pencil } from 'lucide-react';
import { withBasePath } from '@/lib/base-path';
import { workspaceLocalStorage } from '@/lib/workspace-storage';
import { Button } from './ui/button';
import { Markdown } from './markdown';
import { Modal } from './ui/modal';

export function usePracticePreferences() {
  const [preferences,setPreferences]=useState<{font:'small'|'standard'|'large';autoExpand:boolean;autoNext:boolean}>({font:'standard',autoExpand:true,autoNext:false});
  const preferencesLoaded=useRef(false);
  useEffect(()=>{
    try {
      const saved=JSON.parse(workspaceLocalStorage.getItem('lms.practice.preferences')??'{}');
      setPreferences({font:['small','standard','large'].includes(saved.font)?saved.font:'standard',autoExpand:typeof saved.autoExpand==='boolean'?saved.autoExpand:true,autoNext:saved.autoNext===true});
    } catch {/* Defaults work without browser storage. */}
  },[]);
  useEffect(()=>{
    if(!preferencesLoaded.current){preferencesLoaded.current=true;return;}
    try {workspaceLocalStorage.setItem('lms.practice.preferences',JSON.stringify(preferences));} catch {/* Settings remain usable for this visit. */}
  },[preferences]);
  return [preferences,setPreferences] as const;
}

export function PracticeFontSetting({value,onChange}:{value:'small'|'standard'|'large';onChange:(font:'small'|'standard'|'large')=>void}) {
  return <div className="practice-setting-section"><fieldset className="practice-setting-font"><legend>字号</legend>
    {(['small','standard','large'] as const).map(font=><Button key={font} size="sm" aria-pressed={value===font} onClick={()=>onChange(font)}>{font==='small'?'小':font==='standard'?'标准':'大'}</Button>)}
  </fieldset></div>;
}

export function PracticeSettingSwitch({label,hint,checked,disabled,onChange}:{label:string;hint:string;checked:boolean;disabled?:boolean;onChange:(checked:boolean)=>void}) {
  return <label className="practice-setting-check"><span>{label}<small>{hint}</small></span><input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={event=>onChange(event.target.checked)}/><span className="practice-setting-track" aria-hidden="true"/></label>;
}

export function PracticeVerdictHeading({correct,reference=false}:{correct?:boolean|null;reference?:boolean}) {
  const verdict=reference?'reference':correct===true?'correct':correct===false?'incorrect':'pending';
  return <div className="original-feedback-heading" data-verdict={verdict}>
    <div className="original-verdict">
      {verdict==='reference'?<span className="original-verdict-icon"><BookOpen size={18} aria-hidden="true"/></span>:<img src={withBasePath(`/practice/verdict-${verdict}.webp`)} width={34} height={34} alt=""/>}
      <h3>{{reference:'参考答案与解析',correct:'正确',incorrect:'错误',pending:'待核对'}[verdict]}</h3>
    </div>
  </div>;
}

export function PracticeVerdictAdjustment({onToggle,children}:{onToggle?:()=>void;children:(close:()=>void)=>ReactNode}) {
  const [open,setOpen]=useState(false);
  const id=useId(),trigger=useRef<HTMLButtonElement>(null);
  function close(){trigger.current?.focus();setOpen(false);}
  return <div className="original-verdict-adjustment" onKeyDown={event=>{
    if(event.key==='Escape'&&open){event.stopPropagation();close();}
  }}>
    <Button ref={trigger} size="sm" variant="ghost" aria-expanded={open} aria-controls={id} onClick={()=>{onToggle?.();setOpen(value=>!value);}}><Pencil size={14} aria-hidden="true"/>修改判定</Button>
    <div id={id} className="original-verdict-controls" role="group" aria-label="判定选项" data-open={open} inert={!open}>{children(close)}</div>
  </div>;
}

export function PracticeAnswerSheet({open,onOpenChange,items,index,onSelect,disabled}:{open:boolean;onOpenChange:(open:boolean)=>void;items:{id:string;number:string|number;label?:string|number;answered:boolean;correct?:boolean|null}[];index:number;onSelect:(index:number)=>void;disabled?:boolean}) {
  return <Modal open={open} onOpenChange={onOpenChange} title="答题卡" description={`已答 ${items.filter(item=>item.answered).length} / ${items.length} 题`}>
    <div className="practice-answer-sheet"><div className="answer-sheet-legend"><span>未答</span><span>已答</span><span>当前题</span></div>
      <div className="answer-sheet-grid">{items.map((item,position)=><button key={item.id} type="button" aria-label={`第 ${item.number} 题，${item.answered?'已答':'未答'}`} aria-current={position===index?'step':undefined} data-answered={item.answered} data-result={item.correct===true?'correct':item.correct===false?'wrong':undefined} disabled={disabled} onClick={()=>{onSelect(position);onOpenChange(false);}}>{item.label??position+1}</button>)}</div>
    </div>
  </Modal>;
}

export function PracticeSolution({answer,explanation,answerOrigin,explanationIsAI,response,responseLabel='你的作答',showExplanation}:{
  answer:string;explanation:string;answerOrigin?:string;explanationIsAI?:boolean;response?:string;responseLabel?:string;showExplanation:boolean;
}){
  return <div className="original-round-solution">
    <div className={`original-answer-comparison${response!==undefined?' has-response':''}`}>
      {response!==undefined&&<div className="original-solution-response">
        <strong>{responseLabel}</strong><Markdown text={response||'未作答'}/>
      </div>}
      <div className="original-solution-answer">
        <div className="original-answer-label"><strong>参考答案</strong>{answerOrigin&&<span className="original-solution-origin">{answerOrigin}</span>}</div>
        <Markdown text={answer||'待补齐'}/>
      </div>
    </div>
    {showExplanation&&<div className="original-solution-explanation">
      <div className="original-answer-label"><h4>解析</h4>{explanationIsAI&&<span className="original-solution-origin">AI 生成</span>}</div>
      <Markdown text={explanation||'暂无解析'}/>
    </div>}
  </div>;
}
