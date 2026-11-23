// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Material } from '@/lib/types';
import { ExamWorkspace } from './exam-workspace';

vi.mock('next/dynamic', () => ({default:()=>()=>null}));

it('uses the shared answer card and persists PDF verdicts without removing the answer',async()=>{
  const writes:unknown[]=[];
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init?:RequestInit)=>{
    if(init?.method==='PUT')writes.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(init?.method==='PUT'?{revision:writes.length+1}:{revision:1,record:{answers:{'7':'已有答案'},marks:{},annotations:{}}}));
  }));
  const div=document.createElement('div');document.body.append(div);const root=createRoot(div);
  const material={id:'paper',chapter:'历年套卷',mime:'application/pdf',name:'原卷.pdf',status:'ready'} as Material;
  async function click(name:string){
    const target=[...document.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.getAttribute('aria-label')===name||button.textContent===name);
    expect(target).toBeTruthy();
    await act(async()=>target!.click());
  }
  try {
    await act(async()=>root.render(<ExamWorkspace courseId="c" materials={[material]} questionNumbers={[3,7]}/>));
    await click('打开答题卡');
    const item=document.querySelector('button[aria-label="第 7 题，已答"]');
    expect(item?.textContent).toBe('7');
    await click('第 7 题，已答');
    expect((div.querySelector('textarea') as HTMLTextAreaElement).value).toBe('已有答案');
    await click('修改判定');await click('还需练习');
    expect(div.querySelector('.original-verdict h3')?.textContent).toBe('错误');
    await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
    expect(writes[0]).toMatchObject({record:{answers:{'7':'已有答案'},marks:{'7':'wrong'}}});
    await click('修改判定');await click('暂不确定');
    await act(async()=>{await vi.advanceTimersByTimeAsync(1000);});
    expect(div.querySelector('.original-verdict h3')?.textContent).toBe('待核对');
    expect(writes[1]).toMatchObject({record:{answers:{'7':'已有答案'},marks:{}}});
  } finally {
    await act(async()=>root.unmount());div.remove();vi.useRealTimers();vi.unstubAllGlobals();
  }
});
