'use client';
import { useState, type ReactNode } from 'react';
import type { OriginalQuestion } from '@/lib/question-bank-types';
import { Markdown } from './markdown';

export function QuestionAnswerVersions({question,children,alternative,onChange,showExplanation=true}:{question:OriginalQuestion;children:ReactNode;alternative?:ReactNode;onChange?:()=>void;showExplanation?:boolean}) {
  const [showAI,setShowAI]=useState(false);
  if(!question.aiAlternative)return children;
  const primaryLabel=question.answerSource==='manual'?'我的修订答案':question.answerSource==='supplement'?'资料答案':'原文答案';
  function choose(ai:boolean){setShowAI(ai);onChange?.();}
  return <div className="question-answer-versions">
    <div className="question-answer-switch" role="group" aria-label="选择参考答案">
      <button type="button" aria-pressed={!showAI} onClick={()=>choose(false)}>{primaryLabel}</button>
      <button type="button" aria-pressed={showAI} onClick={()=>choose(true)}>AI 参考答案</button>
    </div>
    {showAI?alternative??<div className="original-solution">
      <div className="original-solution-answer"><strong>【答案】</strong><Markdown text={question.aiAlternative.answer}/></div>
      {showExplanation&&<div className="original-solution-explanation"><strong>【解析】</strong><Markdown text={question.aiAlternative.explanation||'暂无解析'}/></div>}
    </div>:children}
  </div>;
}
