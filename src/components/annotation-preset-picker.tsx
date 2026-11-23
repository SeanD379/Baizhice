'use client';
import { useId } from 'react';
import { LogIn } from 'lucide-react';
import { annotationDestinationNames, studyPresets, type AnnotationDestination, type StudyPreset } from '@/lib/material-study';

export function annotationPreset(instruction:string):StudyPreset|undefined {
  return (Object.keys(studyPresets) as StudyPreset[]).find(id=>studyPresets[id].description===instruction);
}

export type AnnotationSettings = {
  destination: AnnotationDestination;
  onDestination: (destination:AnnotationDestination)=>void;
  hasQuestions: boolean;
  supplementAnswers: boolean;
  onSupplement: (enabled:boolean)=>void;
  onLogin?: ()=>void;
};
export function AnnotationPresetPicker({destination,onDestination,hasQuestions,supplementAnswers,onSupplement,onLogin,disabled=false,autoFocus=false}:AnnotationSettings&{disabled?:boolean;autoFocus?:boolean}) {
  const name=useId(),supplementMessageId=useId();
  const unavailableReason=!hasQuestions&&!disabled?'未识别到原题':undefined;
  return <fieldset className="annotation-preset-picker" aria-label="批注收录去向" disabled={disabled}>
    <legend>收录到</legend>
    <div>{(Object.keys(annotationDestinationNames) as AnnotationDestination[]).map(id=><label key={id} className={destination===id?'is-selected':''}>
      <input type="radio" name={name} value={id} checked={destination===id} disabled={!hasQuestions&&id!=='notebook'} autoFocus={autoFocus&&destination===id} onChange={()=>onDestination(id)}/>
      <span>{annotationDestinationNames[id]}</span>
    </label>)}</div>
    <label className="annotation-supplement">
      <input type="checkbox" aria-label="AI 补充答案与解析" aria-describedby={onLogin||unavailableReason?supplementMessageId:undefined} checked={supplementAnswers} disabled={!hasQuestions} onChange={event=>onSupplement(event.target.checked)}/>
      AI 补充答案与解析
      {unavailableReason&&<span className="annotation-supplement-reason" id={supplementMessageId}>{unavailableReason}</span>}
    </label>
    {onLogin&&<div className="annotation-ai-login">
      <span id={supplementMessageId} role="status">登录后可用 AI 补充</span>
      <button type="button" onClick={onLogin}><LogIn size={13} aria-hidden="true"/>去登录</button>
    </div>}
  </fieldset>;
}
