// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import WordPreview from './word-preview';

it.each([
  [401,'访客会话已失效，请重新登录后查看原文件。',true],
  [500,'原文件暂时无法读取，请重试。',false],
])('offers the correct recovery action after a Word file responds with %i',async(status,message,login)=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(null,{status})));
  document.documentElement.dataset.workspace='guest-test';
  const mount=document.createElement('div');
  document.body.append(mount);
  const root=createRoot(mount);
  try{
    await act(async()=>root.render(<WordPreview url="/api/files/file" name="练习.docx"/>));
    await act(async()=>mount.querySelector('iframe')!.dispatchEvent(new Event('load')));
    expect(mount.querySelector('.preview-error p')?.textContent).toBe(message);
    expect(!!mount.querySelector('.preview-error a[href="/login"]')).toBe(login);
    expect(!!mount.querySelector('.preview-error button')).toBe(!login);
  }finally{
    await act(async()=>root.unmount());
    mount.remove();
    delete document.documentElement.dataset.workspace;
    vi.unstubAllGlobals();
  }
});
