// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { previewQuoteRange, previewRegionText } from './preview-annotations';
import { PreviewAnnotations } from './preview-annotations';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

it('moves the annotation composer by its header, keeps its position when scrolling and stays inside the viewport',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  vi.stubGlobal('innerWidth',1000);vi.stubGlobal('innerHeight',800);
  const page=document.createElement('section'),mount=document.createElement('div');document.body.append(page,mount);
  vi.spyOn(page,'getBoundingClientRect').mockReturnValue({left:100,top:100,width:500,height:400} as DOMRect);
  vi.spyOn(HTMLElement.prototype,'offsetWidth','get').mockReturnValue(320);
  vi.spyOn(HTMLElement.prototype,'offsetHeight','get').mockReturnValue(260);
  const pending={kind:'region' as const,page:1,quote:'选区文字',prefix:'',suffix:'',rects:[{x:.1,y:.1,width:.2,height:.1}]};
  const composer={destination:'notebook' as const,hasQuestions:false,supplementAnswers:false,busy:'',onDestination:vi.fn(),onSupplement:vi.fn(),onCancel:vi.fn(),onSave:vi.fn(),canOrganize:true,onOrganize:vi.fn(),onDetails:vi.fn()};
  const root=createRoot(mount);
  try{
    await act(async()=>root.render(<PreviewAnnotations root={page} page={1} pending={pending} composer={composer}/>));
    const popup=document.querySelector<HTMLFormElement>('.file-annotation-composer')!,header=popup.querySelector('header')!;
    expect([...popup.querySelectorAll<HTMLInputElement>('input[type="radio"]:disabled')].map(input=>input.value)).toEqual(['practice','mistakes']);
    expect(popup.querySelector('[role="status"]')).toBeNull();
    await act(async()=>popup.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());expect(composer.onOrganize).toHaveBeenCalledOnce();expect(composer.onSave).not.toHaveBeenCalled();
    const pointer=async(target:Element,type:string,x:number,y:number)=>act(async()=>{const event=new MouseEvent(type,{bubbles:true,clientX:x,clientY:y});Object.defineProperty(event,'pointerId',{value:1});target.dispatchEvent(event);});
    const position=()=>({left:parseFloat(popup.style.left),top:parseFloat(popup.style.top)}),initial=position();
    await pointer(header,'pointerdown',170,200);await pointer(header,'pointermove',270,280);
    expect(position()).toEqual({left:initial.left+100,top:initial.top+80});
    await pointer(header,'pointerup',270,280);await pointer(header,'pointermove',400,400);
    expect(position()).toEqual({left:initial.left+100,top:initial.top+80});
    await act(async()=>document.dispatchEvent(new Event('scroll')));
    expect(position()).toEqual({left:initial.left+100,top:initial.top+80});
    await pointer(popup.querySelector('button')!,'pointerdown',280,280);await pointer(header,'pointermove',400,400);
    expect(position()).toEqual({left:initial.left+100,top:initial.top+80});
    vi.stubGlobal('innerWidth',390);vi.stubGlobal('innerHeight',500);
    await act(async()=>window.dispatchEvent(new Event('resize')));
    expect(position()).toEqual({left:58,top:228});
    vi.stubGlobal('innerWidth',1000);vi.stubGlobal('innerHeight',800);
    await act(async()=>root.render(<PreviewAnnotations root={page} page={1} pending={{...pending,rects:[{x:.2,y:.1,width:.2,height:.1}]}} composer={composer}/>));
    expect(position()).toEqual({left:200,top:190});
    await act(async()=>popup.querySelector<HTMLButtonElement>('button')!.click());expect(composer.onCancel).toHaveBeenCalledOnce();
  }finally{await act(async()=>root.unmount());page.remove();mount.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});

it('drags the reading viewport in the grab direction and stops after releasing the pointer',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  const viewport=document.createElement('div'),page=document.createElement('section'),mount=document.createElement('div');
  viewport.className='material-preview-scroll';viewport.style.overflowX='auto';viewport.style.overflowY='auto';viewport.append(page);document.body.append(viewport,mount);
  Object.defineProperties(viewport,{scrollHeight:{value:1600},clientHeight:{value:500},scrollWidth:{value:1200},clientWidth:{value:600}});
  viewport.scrollTop=200;viewport.scrollLeft=100;
  const root=createRoot(mount);
  try{
    await act(async()=>root.render(<PreviewAnnotations root={page} page={1} mode="pan"/>));
    const handle=page.querySelector('.file-annotation-pan');expect(handle).toBeTruthy();
    const pointer=async(type:string,screenX:number,screenY:number,button=0)=>act(async()=>{handle!.dispatchEvent(new MouseEvent(type,{bubbles:true,button,screenX,screenY}));});
    await pointer('pointerdown',300,300);await pointer('pointermove',260,240);
    expect(viewport.scrollLeft).toBe(140);expect(viewport.scrollTop).toBe(260);
    await pointer('pointerup',260,240);await pointer('pointermove',200,180);
    expect(viewport.scrollLeft).toBe(140);expect(viewport.scrollTop).toBe(260);
    await pointer('pointerdown',260,240,2);await pointer('pointermove',200,180);
    expect(viewport.scrollTop).toBe(260);
  }finally{await act(async()=>root.unmount());viewport.remove();mount.remove();vi.unstubAllGlobals();}
});

it('uses nearby text to anchor the selected occurrence of a repeated quotation',()=>{
  const root=document.createElement('section');root.innerHTML='<p>先前定义：相同摘录，条件甲。</p><p>当前定义：相同摘录，条件乙。</p>';
  const range=previewQuoteRange(root,{quote:'相同摘录',prefix:'当前定义：',suffix:'，条件乙。'});
  expect(range?.startContainer.parentElement).toBe(root.lastElementChild);expect(range?.toString()).toBe('相同摘录');
  expect(previewQuoteRange(root,{quote:'相同摘录',prefix:'',suffix:''})).toBeNull();
});
it('locates a quote across formatted text nodes without counting annotation labels',()=>{
  const root=document.createElement('section');root.innerHTML='<p>前文：概念 <b>甲\n 成立</b> 时可以解释关系乙。后文</p><div class="file-annotation-ui">概念甲成立时可以解释关系乙。</div>';
  const range=previewQuoteRange(root,{quote:'概念甲成立时可以解释关系乙。',prefix:'前文：',suffix:'后文'});
  expect(range?.toString().replace(/\s/g,'')).toBe('概念甲成立时可以解释关系乙。');expect(range?.startContainer.parentElement?.tagName).toBe('P');
});
it('does not relocate an old quote when its surrounding text has changed',()=>{
  const root=document.createElement('section');root.textContent='新版：同一概念用于不同条件。';
  expect(previewQuoteRange(root,{quote:'同一概念',prefix:'旧版：',suffix:''})).toBeNull();
});
it('clips a region to the characters inside it rather than taking an intersecting paragraph',()=>{
  const root=document.createElement('section');root.innerHTML='<p>上一题这一题下一题</p><div class="file-annotation-ui">批注</div>';
  vi.spyOn(root,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:90,height:20} as DOMRect);
  const create=document.createRange.bind(document);
  const mock=vi.spyOn(document,'createRange').mockImplementation(()=>{const range=create();Object.defineProperty(range,'getClientRects',{value:()=>[{left:range.startOffset*10,right:range.endOffset*10,top:0,bottom:20,width:(range.endOffset-range.startOffset)*10,height:20}]});return range;});
  try {expect(previewRegionText(root,{x:1/3,y:0,width:1/3,height:1})).toBe('这一题');} finally {mock.mockRestore();}
});


it('draws the reference box from the actual matched text range',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('ResizeObserver',class{observe(){}disconnect(){}});
  const page=document.createElement('section'),mount=document.createElement('div');
  page.innerHTML='<p>第 1 题</p><p>My sister goes to school.</p>';
  document.body.append(page,mount);
  vi.spyOn(page,'getBoundingClientRect').mockReturnValue({left:0,top:0,width:200,height:100} as DOMRect);
  const create=document.createRange.bind(document);
  vi.spyOn(document,'createRange').mockImplementation(()=>{
    const range=create();
    Object.defineProperty(range,'getClientRects',{value:()=>[{left:20,top:40,width:100,height:12}]});
    return range;
  });
  const root=createRoot(mount);
  try{
    const anchor={kind:'text' as const,quote:'My sister goes to school.',prefix:'',suffix:'',rects:[]};
    await act(async()=>root.render(<PreviewAnnotations root={page} page={1} paragraph focusAnchor={anchor} highlightFocus/>));
    expect(page.querySelector('[data-reference-focus]')?.getAttribute('y')).toBe('0.4');
    await act(async()=>root.render(<PreviewAnnotations root={page} page={1} paragraph focusAnchor={{...anchor,quote:'缺失文本'}} highlightFocus/>));
    expect(page.querySelector('[data-reference-focus]')).toBeNull();
  }finally{await act(async()=>root.unmount());page.remove();mount.remove();vi.restoreAllMocks();vi.unstubAllGlobals();}
});
