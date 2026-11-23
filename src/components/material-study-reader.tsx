'use client';
import { withBasePath } from '@/lib/base-path';
import { workspaceFetch, workspaceLocalStorage } from '@/lib/workspace-storage';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronDown, ChevronRight, Hand, Highlighter, LoaderCircle, MessageSquarePlus, Pencil, Scan, Sparkles, Trash2, X } from 'lucide-react';
import type { Material, Reference } from '@/lib/types';
import { annotationDestinationNames, matchAnnotationQuestions, studyPresets, studyQuestionBody, studyDestination, studyDestinationNames, type AnnotationDestination, type StudyDestination, type StudyPreset, type AnnotationAnchor, type MaterialAnnotation, type MaterialStudyTask, type PreviewSelection } from '@/lib/material-study';
import { parseOriginalQuestions } from '@/lib/question-bank';
import type { OriginalQuestion, QuestionBankData } from '@/lib/question-bank-types';
import { collectedPracticeFiles, type PracticeActivity, type PracticeArea, type PracticeHubSummary } from '@/lib/practice-hub';
import type { QuestionImportReport } from '@/lib/material-auto-import';
import { referenceLocation } from '@/lib/document-labels';
import { OriginalFilePreview } from './original-file-preview';
import type { NotebookStore } from './use-notebook';
import { Button } from './ui/button';
import { QuestionAnswerVersions } from './question-answer-versions';
import { Modal } from './ui/modal';
import { AnnotationPresetPicker, annotationPreset, type AnnotationSettings } from './annotation-preset-picker';
import SpotlightCard from './react-bits/SpotlightCard';
import { aiAssistantText } from '@/lib/ai-assistant';
import { studyQuestionCoverage, studyReviewWarnings } from '@/lib/material-study-review';

class StudyRequestError extends Error {
  constructor(message:string,readonly status:number){super(message);}
}
async function request<T>(url:string,body?:object,method='POST'):Promise<T> {
  const response=await workspaceFetch(url,body?{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
  const result=await response.json();if(!response.ok)throw new StudyRequestError(aiAssistantText(result.error??'操作暂未完成，请重试。'),response.status);return result;
}
type Edit={title:string;body:string;excluded?:boolean;destination?:StudyDestination;question?:Pick<OriginalQuestion,'prompt'|'answer'|'explanation'>};
type OrganizeGroup={preset:StudyPreset;materialIds:string[];annotationIds:string[];annotationDestination?:AnnotationDestination;annotationAnswers?:boolean;originals?:boolean};
type OrganizeSelection=OrganizeGroup&{mode:'material'|'annotations';routing?:'auto';taskId?:string;names:string[];groups?:OrganizeGroup[];collect?:boolean;chooseLocation?:boolean};
const reviewCategories=['notebook','practice','mistakes'] as const;
type ReviewCategory=typeof reviewCategories[number];
const reviewCategoryFor=(destination:StudyDestination):ReviewCategory=>destination==='papers'?'practice':destination;
function AnnotationQuote({quote,draft=false}:{quote:string;draft?:boolean}) {
  const text=useRef<HTMLElement|null>(null),contentId=useId();
  const [expanded,setExpanded]=useState(false),[truncated,setTruncated]=useState(false);
  useEffect(()=>{
    const element=text.current;if(!element||expanded)return;
    const measure=()=>setTruncated(element.scrollHeight>element.clientHeight+1);measure();
    const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect();
  },[quote,expanded,draft]);
  const paragraphs=draft?quote.replace(/(?=【[^】\n]{1,24}】)/g,'\n').split(/\n+/).map(part=>part.trim()).filter(Boolean):[];
  return <div className={`annotation-quote${expanded?' is-expanded':''}`}>
    {draft?<div ref={element=>{text.current=element;}} id={contentId} className="study-draft-body">{paragraphs.map((paragraph,index)=>{const label=paragraph.match(/^【[^】]+】/);return <p key={index}>{label?<><strong>{label[0]}</strong>{paragraph.slice(label[0].length)}</>:paragraph}</p>;})}</div>:<span ref={element=>{text.current=element;}} id={contentId}>{quote||'图片选区'}</span>}
    {truncated&&<button type="button" aria-controls={contentId} aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?'收起':'查看更多'}</button>}
  </div>;
}
type Props={courseId:string;aiLoginRequired?:boolean;onLogin?:()=>Promise<void>;material:Material;materials:Material[];reference?:Reference;initialPage?:number;notebook:NotebookStore;onReference:(reference:Reference)=>void;onNotebook:(pageId?:string)=>void;onPractice:(materialId:string,section?:PracticeArea,activity?:PracticeActivity,collectionId?:string)=>void;onExtract?:()=>void;onReload:()=>Promise<unknown>};
export function MaterialStudyReader({courseId,aiLoginRequired=false,onLogin,material,materials,reference,initialPage=1,notebook,onReference,onNotebook,onPractice,onExtract,onReload}:Props) {
  const scope=useRef<HTMLDivElement>(null);
  const inlineResult=useRef<HTMLDivElement>(null);
  const collectionRun=useRef<AbortController|null>(null);
  useEffect(()=>()=>collectionRun.current?.abort(),[courseId,material.id]);
  const supplementDescriptionId=useId();
  const [width,setWidth]=useState(0),[open,setOpen]=useState(false),[resultExpanded,setResultExpanded]=useState(false);
  const [reviewWidth,setReviewWidth]=useState(360),draggingReview=useRef(false),reviewWidthKey=`lms.study.review-width:${courseId}`;
  const maxReviewWidth=Math.max(280,width-332),paneWidth=Math.min(maxReviewWidth,Math.max(280,reviewWidth));
  const [mode,setMode]=useState<'browse'|'pan'|'text'|'region'>('browse'),[annotations,setAnnotations]=useState<MaterialAnnotation[]>([]),[selected,setSelected]=useState<string[]>([]);
  const [hovered,setHovered]=useState<MaterialAnnotation|null>(null);
  const hoverExit=useRef<ReturnType<typeof setTimeout>|null>(null);
  const [editor,setEditor]=useState<{materialId:string;selection:PreviewSelection;annotation?:MaterialAnnotation;instruction:string;destination?:AnnotationDestination;supplementAnswers?:boolean;confirmed:boolean;usesSourceText:boolean}|null>(null);
  const [tasks,setTasks]=useState<MaterialStudyTask[]>([]),[taskId,setTaskId]=useState(''),[edits,setEdits]=useState<Record<string,Edit>>({});
  const [editingSection,setEditingSection]=useState('');
  const [category,setCategory]=useState<ReviewCategory|null>(null);
  const [imports,setImports]=useState<QuestionImportReport[]>([]);
  const [questionBanks,setQuestionBanks]=useState<QuestionBankData[]>([]),[supplementAnswers,setSupplementAnswers]=useState(false);
  const [sessionExpired,setSessionExpired]=useState(false);
  const recordReadFailure=useCallback((reason:unknown)=>{
    if(reason instanceof StudyRequestError&&reason.status===401){setSessionExpired(true);return;}
    setError(reason instanceof Error?reason.message:'整理状态暂不可用，请重试。');
  },[]);
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[referenceStale,setReferenceStale]=useState(false);
  const [consent,setConsent]=useState<OrganizeSelection|null>(null),[adopting,setAdopting]=useState(false),[target,setTarget]=useState('new'),[chapterTitle,setChapterTitle]=useState('资料整理');
  const [access,setAccess]=useState<PracticeHubSummary|null>(null),[accessError,setAccessError]=useState('');
  const [adopted, setAdopted] = useState<{destination:StudyDestination;count:number;collections:{id:string;name:string;materialId:string}[]}[]>([]);
  const epoch=useRef(0),selectionEpoch=useRef(0),dirty=useRef(false),editRef=useRef(edits),tasksRef=useRef(tasks),initializedImports=useRef(new Set<string>());
  editRef.current=edits;tasksRef.current=tasks;
  useEffect(()=>{if(open&&resultExpanded)inlineResult.current?.scrollIntoView?.({block:'nearest'});},[open,resultExpanded,taskId]);
  const materialTasks=tasks.filter(item=>item.materialIds.includes(material.id));
  const task=materialTasks.find(item=>item.id===taskId),running=materialTasks.some(item=>item.state==='queued'||item.state==='running');
  const materialSections=(current:MaterialStudyTask)=>current.sections.filter(section=>section.refs.some(ref=>ref.materialId===material.id));
  const sections=task?materialSections(task):[];
  const annotationUrl=`/api/materials/${encodeURIComponent(material.id)}/annotations`;
  const materialAnnotations=annotations.filter(item=>item.materialId===material.id);
  const annotationResults=new Map<string,MaterialStudyTask[]>();
  const otherResults:MaterialStudyTask[]=[];
  for(const result of materialTasks){
    const id=result.annotationIds[0];
    if(result.mode==='annotations'&&result.annotationIds.length===1&&materialAnnotations.some(item=>item.id===id)){
      annotationResults.set(id,[...(annotationResults.get(id)??[]),result]);
    }else otherResults.push(result);
  }
  const groupedSources=new Map<string,string>();
  for(const result of otherResults){
    if(result.mode!=='annotations'||result.annotationIds.length<2)continue;
    for(const id of result.annotationIds){
      if(materialAnnotations.some(item=>item.id===id)&&!annotationResults.has(id)&&!groupedSources.has(id))groupedSources.set(id,result.id);
    }
  }
  const reviewCount=materialAnnotations.length-groupedSources.size+otherResults.length;
  const taskProtected=!!task&&(!!task.withheld||task.materialIds.some(id=>access?.withheldMaterials?.includes(id)));
  const annotationCategory=(annotation:MaterialAnnotation)=>annotation.destination??'notebook';
  const resultCategories=new Map(materialTasks.map(result=>{
    const destinations=new Set<ReviewCategory>();
    if(!result.withheld&&!result.materialIds.some(id=>access?.withheldMaterials?.includes(id))){
      const cached=savedEdits(result.id);
      for(const section of materialSections(result))destinations.add(reviewCategoryFor(cached[section.id]?.destination??studyDestination(section)));
    }
    if(!destinations.size&&result.annotationDestination)destinations.add(result.annotationDestination);
    return [result.id,destinations] as const;
  }));
  const annotationEntries=materialAnnotations.filter(annotation=>!groupedSources.has(annotation.id)).map(annotation=>{
    const destinations=new Set<ReviewCategory>((annotationResults.get(annotation.id)??[]).flatMap(result=>[...(resultCategories.get(result.id)??[])]));
    if(!destinations.size)destinations.add(annotationCategory(annotation));
    return {annotation,destinations};
  });
  const resultEntries=otherResults.map(result=>{
    const destinations=resultCategories.get(result.id)!;
    const sources=materialAnnotations.filter(annotation=>groupedSources.get(annotation.id)===result.id);
    if(!destinations.size)for(const source of sources)destinations.add(annotationCategory(source));
    return {result,destinations,sources};
  });
  const shownAnnotations=annotationEntries.filter(entry=>!category||entry.destinations.has(category));
  const shownResults=resultEntries.filter(entry=>!category||entry.destinations.has(category));
  function shownAnnotationResults(annotation:MaterialAnnotation){
    return (annotationResults.get(annotation.id)??[]).filter(result=>{
      const destinations=resultCategories.get(result.id);
      return !category||(destinations?.size?destinations.has(category):annotationCategory(annotation)===category);
    });
  }
  const expandedVisible=resultExpanded&&!!task&&(
    shownResults.some(entry=>entry.result.id===task.id)||
    shownAnnotations.some(entry=>shownAnnotationResults(entry.annotation).some(result=>result.id===task.id))
  );
  const shownAnnotationIds=new Set([
    ...shownAnnotations.map(entry=>entry.annotation.id),
    ...shownResults.flatMap(entry=>entry.sources.map(source=>source.id)),
  ]);
  const eligible=materialAnnotations.filter(item=>shownAnnotationIds.has(item.id)&&!item.stale&&item.confirmedText&&item.refs.length);
  const chosen=taskProtected?[]:sections.filter(section=>section.review!=='adopted'&&!(edits[section.id]?.excluded??section.excluded)).map(section=>({...section,destination:edits[section.id]?.destination??studyDestination(section)}));
  const taskBusy=task?.state==='queued'||task?.state==='running';
  const reviewWarnings=task?studyReviewWarnings(task,material.id):[],coverage=task?studyQuestionCoverage(task,material.id):null;
  const resultSummary=!task||taskBusy?''
    :coverage?.missing.length?`有 ${coverage.missing.length} 道已识别的题尚未整理。`
    :task.state==='failed'?'整理未完成。'
    :!sections.length?'本次没有可收录的内容。':'';
  function questionsForQuote(materialId:string,quote:string){
    const bank=questionBanks.find(item=>item.materialId===materialId&&!item.stale);
    const known=matchAnnotationQuestions(quote,bank?.questions.filter(question=>question.origin==='original')??[]);
    return known.length?known:parseOriginalQuestions({id:materialId,name:materials.find(item=>item.id===materialId)?.name??''},[{page:1,text:quote}]);
  }
  const editorQuestions=editor?questionsForQuote(editor.materialId,editor.selection.quote):[];
  const hasQuestions=editorQuestions.length>0;
  const supplementRequested=!!editor?.supplementAnswers&&hasQuestions;
  const needsAILogin=supplementRequested&&(aiLoginRequired||sessionExpired);
  const editorSettings:AnnotationSettings|undefined=editor?{
    destination:editor.destination??'notebook',
    onDestination:destination=>setEditor({...editor,destination}),
    hasQuestions,
    supplementAnswers:supplementRequested,
    ...(needsAILogin&&onLogin?{onLogin:()=>void perform('前往登录',onLogin)}:{}),
    onSupplement:supplementAnswers=>setEditor({...editor,supplementAnswers}),
  }:undefined;
  const canSaveAnnotation=!!editorSettings&&!needsAILogin&&(editorSettings.destination==='notebook'||editorSettings.hasQuestions);
  const selectedAnnotations=eligible.filter(item=>selected.includes(item.id));
  const previewAnnotation=open&&!resultExpanded&&!editor&&!busy?(hovered?.materialId===material.id?hovered:materialAnnotations.find(item=>item.id===selected.at(-1)&&!item.stale)??null):null;
  const showAnnotations=mode==='text'||mode==='region'||!!editor||!!previewAnnotation||open&&(resultExpanded||mode!=='pan');
  const previewMaterial=previewAnnotation?materials.find(item=>item.id===previewAnnotation.materialId)??material:material;
  const selectedProtected=selectedAnnotations.some(item=>access?.withheldMaterials?.includes(item.materialId));
  const annotationsNeedAI=selectedAnnotations.some(item=>!item.destination||item.supplementAnswers||!questionsForQuote(item.materialId,item.anchor.quote).length);
  const unavailable=!access?accessError||'正在读取 AI 整理状态…':selectedProtected?'所选资料有未交卷考试，交卷后再整理。':annotationsNeedAI&&!access.configured?'尚未配置 AI 整理服务，批注仍可保存。':'';
  const consentNeedsAI=consent?.taskId?(!consent.annotationDestination||!consent.originals||consent.annotationAnswers):(consent?.groups??(consent?[consent]:[])).some(group=>!group.annotationDestination||!group.originals||group.annotationAnswers);
  const consentBlocked=!access||!!consentNeedsAI&&!access.configured||!!consent?.materialIds.some(id=>access.withheldMaterials?.includes(id));
  const consentQuestions=questionBanks.filter(bank=>!bank.stale&&consent?.materialIds.includes(bank.materialId)).flatMap(bank=>bank.questions);
  const missingAnswers=consentQuestions.filter(question=>!question.answer.trim()).length;
  useEffect(()=>{const element=scope.current;if(!element)return;const measure=()=>setWidth(element.clientWidth);measure();const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect();},[]);
  useEffect(()=>{try{const saved=Number(workspaceLocalStorage.getItem(reviewWidthKey)??'360');setReviewWidth(Number.isFinite(saved)&&saved>=280?saved:360);}catch{/* Use the default reading layout. */}},[reviewWidthKey]);
  useEffect(()=>()=>{if(hoverExit.current)clearTimeout(hoverExit.current);},[]);
  function showAnnotationPreview(annotation:MaterialAnnotation){if(annotation.stale||editor||busy)return;if(hoverExit.current)clearTimeout(hoverExit.current);hoverExit.current=null;setHovered(annotation);}
  function hideAnnotationPreview(){if(hoverExit.current)clearTimeout(hoverExit.current);hoverExit.current=setTimeout(()=>{setHovered(null);hoverExit.current=null;},120);}
  function resizeReview(value:number){const next=Math.round(Math.min(maxReviewWidth,Math.max(280,value)));setReviewWidth(next);try{workspaceLocalStorage.setItem(reviewWidthKey,String(next));}catch{/* Preserve this visit's layout. */}}
  useEffect(()=>{setSelected([]);setAnnotations([]);setResultExpanded(false);setCategory(null);setConsent(null);setAdopting(false);setNotice('');setAdopted([]);},[material.id]);
  const mergeTask=useCallback((next:MaterialStudyTask)=>setTasks(items=>[next,...items.filter(item=>item.id!==next.id)]),[]);
  useEffect(()=>{
    const turn=++epoch.current;selectionEpoch.current++;setMode('browse');setHovered(null);setError('');setReferenceStale(false);setEditor(old=>old?.materialId===material.id?old:null);setBusy(old=>old==='识别选区文字'?'':old);
    void request<{annotations:MaterialAnnotation[];sourceHash:string}>(annotationUrl).then(result=>{if(turn===epoch.current){setAnnotations(result.annotations??[]);setReferenceStale(!!reference?.sourceHash&&!!result.sourceHash&&reference.sourceHash!==result.sourceHash);}}).catch(reason=>{if(turn===epoch.current)recordReadFailure(reason);});
  },[annotationUrl,reference?.sourceHash,recordReadFailure]);
  useEffect(()=>{let alive=true;setTaskId('');void request<{tasks:MaterialStudyTask[]}>(`/api/generation?action=study-list&courseId=${encodeURIComponent(courseId)}&materialId=${encodeURIComponent(material.id)}`).then(result=>{if(alive){const current=(result.tasks??[]).filter(item=>item.materialIds.includes(material.id));setTasks(current);setTaskId(current[0]?.id??'');}}).catch(reason=>{if(alive)recordReadFailure(reason);});return()=>{alive=false;};},[courseId,material.id,recordReadFailure]);
  useEffect(()=>{let alive=true;const read=()=>void request<PracticeHubSummary>(`/api/practice-hub?courseId=${encodeURIComponent(courseId)}&section=knowledge`).then(result=>{if(alive){setAccess(result);setAccessError('');}}).catch(()=>{if(alive){setAccess(null);setAccessError('AI 整理状态暂不可用，请重新打开批注栏重试。');}});read();const timer=open?setInterval(read,4000):undefined;return()=>{alive=false;if(timer)clearInterval(timer);};},[courseId,open]);
  useEffect(()=>{
    dirty.current=false;let restored:Record<string,Edit>={};if(!taskProtected)try{restored=JSON.parse(workspaceLocalStorage.getItem(`lms.study.draft:${taskId}`)??'{}');}catch{/* Server drafts remain available. */}
    setEdits(restored);setEditingSection('');dirty.current=!!task&&materialSections(task).some(section=>!!restored[section.id]);
  },[taskId,taskProtected,material.id]);
  useEffect(()=>{
    let alive=true;const read=async()=>{
      try{const result=await request<{imports:QuestionImportReport[];banks?:QuestionBankData[]}>(`/api/question-banks?courseId=${encodeURIComponent(courseId)}`);if(!alive)return;setImports(result.imports??[]);setQuestionBanks(result.banks??[]);
        const ids=materials.filter(item=>!item.excluded&&!item.conflictResolution&&item.status!=='review'&&!initializedImports.current.has(item.id)&&!result.imports?.some(report=>report.materialId===item.id)).map(item=>item.id);
        if(ids.length){ids.forEach(id=>initializedImports.current.add(id));await request('/api/question-banks',{action:'auto-import',courseId,materialIds:ids,read:true});}
      }catch(reason){if(alive)recordReadFailure(reason);}
    };void read();const timer=setInterval(()=>void read(),4000);return()=>{alive=false;clearInterval(timer);};
    // Material IDs determine the initial import; polling also restores interrupted tasks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[courseId,materials.map(item=>item.id).join(','),recordReadFailure]);
  useEffect(()=>{
    if(!running&&!open)return;let alive=true;const read=()=>{void request<{tasks:MaterialStudyTask[]}>(`/api/generation?action=study-list&courseId=${encodeURIComponent(courseId)}&materialId=${encodeURIComponent(material.id)}`).then(result=>{if(alive){const current=result.tasks.filter(item=>item.materialIds.includes(material.id));setTasks(current);setTaskId(previous=>current.some(item=>item.id===previous)?previous:current[0]?.id??'');}}).catch(reason=>{if(alive)recordReadFailure(reason);});};const timer=setInterval(read,1800);return()=>{alive=false;clearInterval(timer);};
  },[running,open,courseId,material.id,recordReadFailure]);
  async function perform(label:string,operation:()=>Promise<unknown>){if(busy)return;setBusy(label);setError('');try{await operation();}catch(reason){if(reason instanceof StudyRequestError&&reason.status===401){setSessionExpired(true);setError(`${label}未完成。学习空间会话已失效，请刷新后重试。`);}else setError(reason instanceof Error?reason.message:'操作未完成，请重试。');if(!editor)setOpen(true);}finally{setBusy('');}}
  function cancelAnnotation(){if(busy==='保存批注'||busy==='开始整理')return;selectionEpoch.current++;setEditor(null);setMode('browse');setBusy('');setError('');setNotice('');scope.current?.querySelector<HTMLButtonElement>(mode==='pan'?'[aria-label="浏览"]':'[aria-label="批注"]')?.focus();}
  async function pick(selection:PreviewSelection){
    const turn=++selectionEpoch.current,usesSourceText=!!selection.quote.trim();
    setMode('browse');setHovered(null);setOpen(!selection.rects.length);setResultExpanded(false);setError('');setNotice('');
    setEditor({materialId:material.id,selection,instruction:studyPresets.notes.description,confirmed:selection.kind==='text'||usesSourceText,usesSourceText});
    if(selection.kind!=='region'||usesSourceText||!selection.image)return;
    setBusy('识别选区文字');
    try {
      const result=await request<{text:string;confidence:number}>(annotationUrl,{action:'recognize',image:selection.image});if(turn!==selectionEpoch.current)return;
      const ocrText=result.text.trim().slice(0,16000),confirmed=!ocrText||result.confidence>=85;
      setEditor(old=>old&&old.materialId===material.id?{...old,selection:{...old.selection,quote:ocrText,recognition:{sourceText:'',ocrText,confidence:result.confidence}},confirmed}:old);
      setNotice(confirmed?'选区已读取，截图与文字会一同用于整理。':'部分文字识别不清，请核对后再用于整理。');
    } catch(reason){if(turn===selectionEpoch.current){setEditor(old=>old?{...old,confirmed:true}:old);setNotice(`文字识别暂未完成，截图已保留。${reason instanceof Error?reason.message:''}`);}}
    finally {if(turn===selectionEpoch.current)setBusy('');}
  }
  async function saveAnnotation(){if(!editor||!editorSettings||!canSaveAnnotation)return;const result=await request<{annotation:MaterialAnnotation}>(`/api/materials/${editor.materialId}/annotations`,{anchor:editor.selection,instruction:editor.instruction,destination:editorSettings.destination,supplementAnswers:editorSettings.supplementAnswers,confirmedText:editor.confirmed,...(editor.selection.image?{image:editor.selection.image}:{}),...(editor.annotation?{id:editor.annotation.id,revision:editor.annotation.revision}:{})},editor.annotation?'PATCH':'POST');setAnnotations(items=>[...items.filter(item=>item.id!==result.annotation.id),result.annotation].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)));if(result.annotation.confirmedText&&result.annotation.refs.length)setSelected(ids=>[...new Set([...ids,result.annotation.id])]);setEditor(null);setNotice('批注已保存，可继续批注或统一整理。');return result.annotation;}
  function locate(annotation:MaterialAnnotation){
    const {anchor}=annotation;
    const sourceText=anchor.recognition?.sourceText;
    const unchangedSource=!annotation.stale&&!!sourceText?.trim()&&anchor.quote===sourceText;
    const confirmed=annotation.confirmedText||unchangedSource;
    const usesSourceText=!annotation.stale&&confirmed&&!!(sourceText??anchor.quote).trim();
    const ref=annotation.refs[0]??{materialId:annotation.materialId,name:annotation.name,page:anchor.page??anchor.displayPage??1,snippet:anchor.quote,location:anchor.kind==='region'&&!anchor.page?'image' as const:/\.(docx|txt)$/i.test(annotation.name)?'paragraph' as const:/\.pptx$/i.test(annotation.name)?'slide' as const:/\.(png|jpe?g|webp)$/i.test(annotation.name)?'image' as const:'page' as const,sourceHash:annotation.sourceHash};
    onReference({...ref,anchor:{quote:anchor.quote,prefix:anchor.prefix,suffix:anchor.suffix,rects:anchor.rects,displayPage:anchor.displayPage}});
    setEditor({materialId:annotation.materialId,selection:anchor,annotation,instruction:annotation.instruction,destination:annotation.destination,supplementAnswers:annotation.supplementAnswers,confirmed,usesSourceText});
    setOpen(true);setResultExpanded(false);
  }
  async function organizeGroup(input:OrganizeSelection,group:OrganizeGroup){
    const result=await request<{task:MaterialStudyTask}>('/api/generation',{action:'study-organize',courseId,mode:input.mode,preset:group.preset,materialIds:group.materialIds,annotationIds:group.annotationIds,taskId:input.taskId,...(input.routing==='auto'?{routing:input.routing,supplementAnswers}:{}),confirmed:true});
    mergeTask(result.task);
    return result.task;
  }
  async function organize(input:OrganizeSelection){
    for(const group of input.groups??[input])setTaskId((await organizeGroup(input,group)).id);
    setCategory(null);setResultExpanded(true);setOpen(true);setConsent(null);setNotice('整理结果可查看。');
  }
  function collectionGroups(group:OrganizeGroup){
    const pending=new Set(group.annotationIds);
    const planned:{group:OrganizeGroup;saved?:MaterialStudyTask}[]=[];
    for(const saved of tasksRef.current){
      if(saved.mode!=='annotations'||saved.stale||saved.withheld||(saved.preset??'notes')!==group.preset||
        saved.annotationDestination!==group.annotationDestination||!!saved.supplementAnswers!==!!group.annotationAnswers||
        !saved.annotationIds.length||!saved.annotationIds.every(id=>pending.has(id)))continue;
      planned.push({group:{...group,annotationIds:saved.annotationIds},saved});
      for(const id of saved.annotationIds)pending.delete(id);
    }
    if(pending.size)planned.push({group:{...group,annotationIds:[...pending]}});
    return planned;
  }
  async function waitForResult(initial:MaterialStudyTask,signal:AbortSignal){
    let current=initial;
    const deadline=Date.now()+6*60*1000;
    while(!signal.aborted&&(current.state==='queued'||current.state==='running')){
      if(Date.now()>=deadline)throw new Error('整理仍在进行，可稍后从原卡片继续收录。');
      await new Promise(resolve=>setTimeout(resolve,1000));
      if(signal.aborted)break;
      current=(await request<{task:MaterialStudyTask}>(`/api/generation?action=study-task&courseId=${encodeURIComponent(courseId)}&taskId=${encodeURIComponent(current.id)}`)).task;
      mergeTask(current);
    }
    return current;
  }
  async function collectAnnotations(input:OrganizeSelection){
    const controller=new AbortController();
    collectionRun.current=controller;
    setNotice('');
    setAdopted([]);
    let remaining=0;
    let incomplete=false;
    const accepted:MaterialStudyTask['sections']=[];
    try{
      for(const {group,saved} of (input.groups??[input]).flatMap(collectionGroups)){
        const initial=saved&&saved.state!=='failed'&&saved.state!=='partial'?saved
          :await organizeGroup({...input,taskId:saved?.id},group);
        const current=await waitForResult(initial,controller.signal);
        if(controller.signal.aborted)return;
        if(current.stale||current.withheld)throw new Error('来源已变化或受保护，请回到原卡片查看。');
        if(current.state==='partial'||current.state==='failed')incomplete=true;
        if(!materialSections(current).length){incomplete=true;continue;}
        const result=await collectDraft(current);
        if(controller.signal.aborted)return;
        remaining+=result.remaining;
        accepted.push(...result.accepted);
      }
      setConsent(null);
      setNotice(remaining||incomplete?'部分内容暂未收录，可在原卡片查看原因。':accepted.length?'':'所选内容已收录或未勾选。');
    }finally{
      if(!controller.signal.aborted&&accepted.length)showCollected(accepted);
      if(collectionRun.current===controller)collectionRun.current=null;
    }
  }
  function startOrganize(input:{mode:'material'|'annotations';taskId?:string;collect?:boolean}){
    const saved=input.taskId?materialTasks.find(item=>item.id===input.taskId):undefined,annotationIds=saved?.annotationIds??(input.mode==='annotations'?selectedAnnotations.map(item=>item.id):[]),materialIds=saved?.materialIds??(input.mode==='annotations'?[...new Set(selectedAnnotations.map(item=>item.materialId))]:[material.id]),groups:OrganizeGroup[]=[];
    if(input.mode==='annotations'&&!saved)for(const annotation of selectedAnnotations){
      const annotationDestination=annotation.destination,annotationAnswers=annotation.supplementAnswers;
      const originals=annotationDestination?!!questionsForQuote(annotation.materialId,annotation.anchor.quote).length:undefined;
      const preset=annotationDestination?'notes':annotationPreset(annotation.instruction)??'notes';
      let group=groups.find(item=>item.preset===preset&&item.annotationDestination===annotationDestination&&item.annotationAnswers===annotationAnswers&&item.originals===originals);
      if(!group){group={preset,annotationDestination,annotationAnswers,originals,annotationIds:[],materialIds:[]};groups.push(group);}
      group.annotationIds.push(annotation.id);if(!group.materialIds.includes(annotation.materialId))group.materialIds.push(annotation.materialId);
    }
    setError('');setSupplementAnswers(saved?.supplementAnswers??false);
    const selection:OrganizeSelection={...input,...(saved?.routing||!saved&&input.mode==='material'?{routing:'auto' as const}:{}),preset:saved?.preset??groups[0]?.preset??'notes',annotationDestination:saved?.annotationDestination??groups[0]?.annotationDestination,annotationAnswers:saved?.supplementAnswers??groups[0]?.annotationAnswers,originals:saved?!!saved.sourceQuestions?.length:groups[0]?.originals,annotationIds,materialIds,...(groups.length>1?{groups}:{}),names:materialIds.map(id=>materials.find(item=>item.id===id)?.name??annotations.find(item=>item.materialId===id)?.name??'所选资料')};
    if(input.collect){
      selection.chooseLocation=groups.some(group=>{
        if(!group.annotationDestination||group.annotationDestination==='notebook')return true;
        return collectionGroups(group).some(({saved})=>{
          if(!saved)return false;
          const cached=savedEdits(saved.id);
          return materialSections(saved).some(section=>section.review!=='adopted'&&
            !(cached[section.id]?.excluded??section.excluded)&&(cached[section.id]?.destination??studyDestination(section))==='notebook');
        });
      });
      if(!selection.chooseLocation&&!annotationsNeedAI){
        void perform('收录批注',()=>collectAnnotations(selection));
        return;
      }
    }
    setConsent(selection);
  }
  function changeEdit(id:string,patch:Partial<Edit>){const section=task?.sections.find(item=>item.id===id);if(!section)return;setEdits(items=>{const next={...items,[id]:{...(items[id]??{title:section.title,body:section.body,excluded:section.excluded}),...patch}};editRef.current=next;dirty.current=true;try{workspaceLocalStorage.setItem(`lms.study.draft:${taskId}`,JSON.stringify(next));}catch{/* Explicit save still writes the server draft. */}return next;});}
  function changeQuestion(id:string,patch:Partial<Pick<OriginalQuestion,'prompt'|'answer'|'explanation'>>){const original=task?.sections.find(section=>section.id===id)?.question;if(!original)return;const question={prompt:original.prompt,answer:original.answer,explanation:original.explanation,...edits[id]?.question,...patch};changeEdit(id,{question,body:studyQuestionBody({...original,...question})});}
  function savedEdits(id:string):Record<string,Edit>{
    if(id===taskId)return editRef.current;
    try{return JSON.parse(workspaceLocalStorage.getItem(`lms.study.draft:${id}`)??'{}');}
    catch{return {};}
  }
  async function saveDraft(current=tasksRef.current.find(item=>item.id===taskId)){
    if(!current)throw new Error('草稿不存在。');
    const cached=savedEdits(current.id);
    const changes=Object.entries(cached).filter(([id])=>materialSections(current).some(section=>section.id===id&&section.review!=='adopted')).map(([id,edit])=>({id,...edit}));
    if(!changes.length)return current;
    const result=await request<{task:MaterialStudyTask}>('/api/generation',{action:'study-edit',courseId,taskId:current.id,revision:current.revision,edits:changes},'PATCH');
    mergeTask(result.task);
    const remaining={...cached};
    for(const change of changes)delete remaining[change.id];
    if(current.id===taskId){
      dirty.current=false;
      editRef.current=remaining;
      setEdits(remaining);
    }
    try{
      if(Object.keys(remaining).length)workspaceLocalStorage.setItem(`lms.study.draft:${current.id}`,JSON.stringify(remaining));
      else workspaceLocalStorage.removeItem(`lms.study.draft:${current.id}`);
    }catch{/* The saved draft is persisted on the server. */}
    return result.task;
  }
  async function collectDraft(initial?:MaterialStudyTask,onlyIds?:string[]){
    const current=await saveDraft(initial);
    const selectedDrafts=materialSections(current).filter(section=>!section.excluded&&section.review!=='adopted'&&(!onlyIds||onlyIds.includes(section.id)));
    if(!selectedDrafts.length)return {accepted:[],remaining:0};
    const knowledge=selectedDrafts.filter(section=>studyDestination(section)==='notebook');
    let notebookRevision:number|undefined;
    if(knowledge.length){
      if(!await notebook.flush('收录前保存个人笔记'))throw new Error('个人笔记尚未同步，请先保存或处理同步冲突。');
      notebookRevision=notebook.getCurrent()?.revision;
      if(!notebookRevision)throw new Error('活页暂未读取，请稍后重试。');
    }
    const location=target.startsWith('page:')?{pageId:target.slice(5)}
      :target.startsWith('chapter:')?{chapterId:target.slice(8)}
      :{chapterTitle:chapterTitle.trim()||'资料整理'};
    const targets=knowledge.map(section=>({sectionId:section.id,...location}));
    const chosenIds=selectedDrafts.map(section=>section.id);
    const result=await request<{task:MaterialStudyTask}>('/api/generation',{
      action:'study-adopt',autoReview:true,courseId,taskId:current.id,revision:current.revision,chosenIds,notebookRevision,targets,
    });
    mergeTask(result.task);
    const selected=new Set(chosenIds);
    const accepted=result.task.sections.filter(section=>selected.has(section.id)&&section.review==='adopted');
    if(knowledge.length)await notebook.reload();
    if(accepted.length)await onReload();
    return {accepted,remaining:chosenIds.length-accepted.length};
  }
  function showCollected(accepted:MaterialStudyTask['sections']){
    setAdopted((Object.keys(studyDestinationNames) as StudyDestination[]).map(destination=>{
      const sections=accepted.filter(section=>studyDestination(section)===destination);
      const collections=[...new Map(sections.flatMap(section=>section.practice?.collections?.map(collection=>[collection.id,{...collection,materialId:section.practice!.materialId}] as const)??[])).values()];
      return {destination,count:sections.length,collections};
    }).filter(item=>item.count));
  }
  async function adopt(){
    const {accepted,remaining}=await collectDraft(undefined,chosen.map(section=>section.id));
    setEditingSection('');
    setAdopting(false);
    setNotice(remaining?`有 ${remaining} 项需要处理，已保留在草稿中。`:'');
    showCollected(accepted);
  }
  const canUndoCollection=!!task?.undoCollection?.sectionIds.some(id=>sections.some(section=>section.id===id&&section.review==='adopted'));
  async function undoCollection(current=task){
    if(!current?.undoCollection)return;
    let notebookRevision:number|undefined;
    if(current.undoCollection.notebook){
      if(!await notebook.flush('撤销收录前保存个人笔记'))throw new Error('个人笔记尚未同步，请先保存后再撤销。');
      notebookRevision=notebook.getCurrent()?.revision;
      if(!notebookRevision)throw new Error('活页暂未读取，请稍后重试。');
    }
    const result=await request<{task:MaterialStudyTask}>('/api/generation',{action:'study-undo-collection',courseId,taskId:current.id,revision:current.revision,notebookRevision});
    mergeTask(result.task);
    setAdopted([]);
    setNotice('已撤销收录，内容已回到草稿。');
    if(notebookRevision)await notebook.reload();
    await onReload();
  }
  const collectingToNotebook=chosen.some(section=>section.destination==='notebook');
  const report=imports.find(item=>item.materialId===material.id);
  const isPaper = material.chapter === '历年套卷' || access?.materials?.some(item => item.id === material.id && item.paper);
  const bank = questionBanks.find(item => item.materialId === material.id && !item.stale);
  const originalQuestions = bank?.questions.filter(question => question.origin === 'original') ?? [];
  const paperReady = originalQuestions.length > 0 && originalQuestions.every(question => question.practiceReview !== 'pending');
  const pendingTask = materialTasks.find(item => item.mode==='material'&&materialSections(item).some(section => !section.excluded && section.review !== 'adopted'));
  const hasPractice = !!(access?.materials && access.knowledge && access.catalog && collectedPracticeFiles(access).some(file => file.material.id === material.id));
  const blockedReason = access?.withheldMaterials?.includes(material.id) ? '这份资料有未交卷考试，交卷后可继续。'
    : material.excluded || material.conflictResolution === 'paused' ? '这份资料已暂停使用。'
    : material.status === 'review' || material.conflictResolution ? '请先核对资料中的疑点。' : '';
  const quickNeedsAI=!hasQuestions||supplementRequested;
  const quickBlocked=blockedReason||(!access?accessError||'正在读取整理状态…':quickNeedsAI&&!access.configured?'AI 整理暂不可用，可以先保存批注。':'');
  const canQuickOrganize=!!editor&&!editor.annotation&&editor.confirmed&&canSaveAnnotation&&!quickBlocked;
  const organizeHint=editor&&!editor.annotation&&editor.confirmed
    ?quickBlocked||(quickNeedsAI?'开始整理会将选区内容发送给 AI。':'')
    :'';
  async function organizeNewAnnotation(){
    if(!canQuickOrganize)return;
    const annotation=await saveAnnotation();
    if(!annotation)return;
    setOpen(true);
    setResultExpanded(false);
    if(annotation.stale||!annotation.confirmedText||!annotation.refs.length)throw new Error('批注已保存，请核对原文出处后再整理。');
    setSelected([annotation.id]);
    await organize({mode:'annotations',preset:'notes',annotationIds:[annotation.id],materialIds:[annotation.materialId],names:[annotation.name]});
  }
  const needsText = !['ready', 'extracted'].includes(material.status);
  function openDraftReview() {
    if (!pendingTask) return;
    setCategory(null);
    openResult(pendingTask.id);
  }
  const studyAction = blockedReason ? null
    : needsText ? { label: report?.state === 'failed' ? '重新识别' : '先识别文字', action: onExtract, disabled: !onExtract || material.extracting }
    : isPaper ? { label: paperReady ? '做原卷' : originalQuestions.length ? '核对原题' : '读取原题',
      action: () => onPractice(material.id, 'papers', paperReady ? 'practice' : 'organize') }
    : pendingTask ? { label: '核对整理草稿', action: openDraftReview }
    : hasPractice ? { label: '前往练习', action: () => onPractice(material.id, 'knowledge', 'file') }
    : { label: '用这份资料出题', action: () => startOrganize({ mode:'material' }), disabled: !access?.configured };
  const anchor:AnnotationAnchor|undefined=!referenceStale&&reference?.anchor?{kind:reference.location==='image'?'region':'text',page:reference.location==='paragraph'||reference.location==='image'?undefined:reference.page,displayPage:reference.anchor.displayPage,quote:reference.anchor.quote,prefix:reference.anchor.prefix??'',suffix:reference.anchor.suffix??'',rects:reference.anchor.rects??[]}:undefined;
  function openResult(id:string){
    setEditor(null);setHovered(null);setTaskId(id);setResultExpanded(true);setOpen(true);
  }
  function toggleResult(id:string){
    if(resultExpanded&&taskId===id)setResultExpanded(false);
    else openResult(id);
  }
  function resultStatus(result:MaterialStudyTask){
    if(result.withheld||result.materialIds.some(id=>access?.withheldMaterials?.includes(id)))return '暂不可查看';
    if(result.stale)return '来源已变更';
    if(result.state==='queued'||result.state==='running')return '整理中';
    const included=materialSections(result).filter(section=>!section.excluded);
    if(included.some(section=>section.reviewIssue))return '需要处理';
    if(result.state==='failed'||result.state==='partial')return '整理未完成';
    if(included.length&&included.every(section=>section.review==='adopted'))return '已收录';
    return included.length?'待收录':'无可收录内容';
  }
  function resultUndo(result:MaterialStudyTask){
    return result.undoCollection&&!result.withheld&&<Button type="button" size="sm" variant="ghost" disabled={!!busy} onClick={()=>void perform('撤销收录',()=>undoCollection(result))}>撤销收录</Button>;
  }
  function annotationCard(annotation:MaterialAnnotation){
    const index=materialAnnotations.indexOf(annotation);
    const kind=annotationPreset(annotation.instruction);
    const results=shownAnnotationResults(annotation);
    const result=results.find(item=>expandedVisible&&item.id===taskId)??results[0];
    const readableResult=result&&!result.stale&&!result.withheld&&!result.materialIds.some(id=>access?.withheldMaterials?.includes(id));
    const resultEdits=readableResult?savedEdits(result.id):{};
    const destinations=readableResult?[...new Set(materialSections(result).map(section=>resultEdits[section.id]?.destination??studyDestination(section)))]:[];
    const destinationLabel=destinations.length?destinations.map(destination=>studyDestinationNames[destination]).join('、')
      :annotation.destination?annotationDestinationNames[annotation.destination]:kind?studyPresets[kind].label:'活页笔记本';
    return <article className={`study-annotation${annotation.stale?' is-stale':''}${selected.includes(annotation.id)?' is-selected':''}${previewAnnotation?.id===annotation.id?' is-previewing':''}`} key={annotation.id} onMouseEnter={()=>showAnnotationPreview(annotation)} onMouseLeave={hideAnnotationPreview} onFocus={()=>showAnnotationPreview(annotation)} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))hideAnnotationPreview();}}>
        <SpotlightCard className="study-annotation-card" spotlightColor="var(--theme-secondary)" intensity={.25} borderGlow={.15} proximity={0} flare={false}>
          <header><label><input aria-label={`选择批注 ${index+1}`} type="checkbox" checked={selected.includes(annotation.id)} disabled={!eligible.some(item=>item.id===annotation.id)} onChange={event=>{setResultExpanded(false);setSelected(ids=>event.target.checked?[...ids,annotation.id]:ids.filter(id=>id!==annotation.id));}}/><b>{index+1}</b><strong>批注 {index+1}</strong></label><span className="annotation-card-actions"><Button size="icon" variant="ghost" aria-label={`编辑原文批注 ${index+1}`} title="编辑原文批注" disabled={!!busy} onClick={()=>locate(annotation)}><Pencil size={14}/></Button><Button size="icon" variant="ghost" aria-label={`删除批注 ${index+1}`} title="删除批注" disabled={!!busy} onClick={()=>void perform('删除批注',async()=>{await request(`/api/materials/${annotation.materialId}/annotations`,{id:annotation.id,revision:annotation.revision},'DELETE');setAnnotations(items=>items.filter(item=>item.id!==annotation.id));setSelected(ids=>ids.filter(id=>id!==annotation.id));setHovered(null);})}><Trash2 size={14}/></Button></span></header>
          {!annotationResults.has(annotation.id)&&!annotation.stale&&annotation.confirmedText&&annotation.refs.length>0&&<small className="study-entry-status">待整理</small>}
          <AnnotationQuote quote={annotation.anchor.quote}/>
          <p className="annotation-instruction"><span>收录到</span><strong>{destinationLabel}</strong>{annotation.supplementAnswers&&<small>AI 补充答案与解析</small>}</p>
          {annotation.stale?<small className="study-warning">原文件或识别文字已变化，请重新定位；批注已保留。</small>
            :!annotation.confirmedText?<Button className="study-review-action" size="sm" disabled={!!busy} onClick={()=>locate(annotation)}>核对识别文字<ChevronRight size={14}/></Button>
            :!annotation.refs.length?<small className="study-warning">请先读取原文件，再核对定位。</small>:null}
          {results.map((result,index)=>{
            const expanded=resultExpanded&&taskId===result.id;
            return <div key={result.id}>
              <button className="study-result-link" type="button" aria-expanded={expanded} aria-controls={expanded?`study-result-${result.id}`:undefined} onClick={()=>toggleResult(result.id)}>
                <strong>{expanded?'收起详情':index===0?'查看整理结果':'查看历史结果'}</strong><small>{resultStatus(result)}</small>{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
              </button>
              {expanded?resultDetails:resultUndo(result)}
            </div>;
          })}
        </SpotlightCard>
      </article>;
  }
  function selectCategory(next:ReviewCategory|null){
    setCategory(next);
    setResultExpanded(false);
    setHovered(null);
  }
  const reviewNavigation=!editor&&<div className="study-review-filters">
    <div className="study-review-categories" role="group" aria-label="按整理方式筛选">
      {reviewCategories.map(value=>{
        const count=annotationEntries.filter(entry=>entry.destinations.has(value)).length+resultEntries.filter(entry=>entry.destinations.has(value)).length;
        return <button key={value} type="button" className="study-review-category" aria-pressed={value===category} disabled={!!busy} onClick={()=>selectCategory(value===category?null:value)}>
          <span>{studyDestinationNames[value]}</span><span className="study-review-count">{count}</span>
        </button>;
      })}
    </div>
    {category&&<button className="study-review-clear" type="button" disabled={!!busy} onClick={()=>selectCategory(null)}>查看全部</button>}
  </div>;
  const resultDetails=expandedVisible&&task&&<div id={`study-result-${task.id}`} className="study-result-details" ref={inlineResult}>
      {!taskProtected&&task.annotationIds.length>1&&<div className="study-result-sources">
        {materialAnnotations.filter(annotation=>task.annotationIds.includes(annotation.id)).map(annotation=><Button key={annotation.id} size="sm" variant="ghost" onClick={()=>locate(annotation)}>查看批注 {materialAnnotations.indexOf(annotation)+1}</Button>)}
      </div>}
      {taskProtected?<p className="study-warning" role="status">相关资料有未交卷考试，草稿内容暂时隐藏。交卷后可继续核对与收录。</p>:<>
        {taskBusy&&<div className="study-task-progress" role="status"><LoaderCircle size={13} className="spin"/>整理中 {task.done}/{task.total}</div>}
        {resultSummary&&<p className="study-result-summary" role="status">{resultSummary}</p>}
        {task.stale&&<p className="study-warning">来源或批注已变化，旧草稿保留，暂不能收录。请重新选择范围整理。</p>}{task.error&&<p className="study-warning">{aiAssistantText(task.error)}</p>}
        {reviewWarnings.length>0&&<details key={`${material.id}:${task.id}`} className="study-warnings"><summary>整理说明（{reviewWarnings.length} 项）</summary><ul>{reviewWarnings.map(warning=><li key={warning.title}><strong>{warning.title}</strong><p>{warning.description}</p></li>)}</ul></details>}
        {task.error&&!task.stale&&task.materialIds.length===1&&<Button size="sm" disabled={!!busy||taskBusy||!access?.configured} onClick={()=>startOrganize({mode:task.mode,taskId:task.id})}>继续未完成批次</Button>}
        {sections.map(section=>{const index=sections.indexOf(section),edit=edits[section.id],excluded=edit?.excluded??section.excluded,supplement=section.generation?.contentOrigin==='ai-supplement',editing=editingSection===section.id&&section.review!=='adopted';return <article className={`study-candidate${excluded?' is-excluded':''}`} key={section.id}>
          <SpotlightCard className="study-draft-card" spotlightColor="var(--theme-secondary)" intensity={.25} borderGlow={.15} proximity={0} flare={false}>
            <header className="study-candidate-heading"><label>{section.review!=='adopted'&&<input type="checkbox" aria-label={`保留${section.destination==='practice'?'题目':'知识点'} ${index+1}`} checked={!excluded} disabled={!!busy||taskBusy} onChange={event=>changeEdit(section.id,{excluded:!event.target.checked})}/>}<b>{index+1}</b></label><strong className="study-draft-title">{editing?'编辑草稿':edit?.title??section.title}</strong>{section.review!=='adopted'&&<Button size="icon" variant="ghost" aria-label={`${editing?'结束编辑':'编辑'}草稿 ${index+1}`} title={editing?'结束编辑':'编辑草稿'} disabled={!!busy||taskBusy||task.stale} onClick={()=>setEditingSection(editing?'':section.id)}>{editing?<X size={14}/>:<Pencil size={14}/>}</Button>}</header>
            {editing?<div className="study-draft-editor"><input aria-label={`${section.question?'题目':'知识点'} ${index+1} 标题`} value={edit?.title??section.title} disabled={!!busy||taskBusy||task.stale} onChange={event=>changeEdit(section.id,{title:event.target.value})}/>{section.question?<>{(['prompt','answer','explanation'] as const).map(field=><label key={field}>{field==='prompt'?'题目':field==='answer'?'参考答案':'解析'}<textarea aria-label={`题目 ${index+1} ${field==='prompt'?'题干':field==='answer'?'答案':'解析'}`} value={edit?.question?.[field]??section.question?.[field]??''} disabled={!!busy||taskBusy||task.stale} onChange={event=>changeQuestion(section.id,{[field]:event.target.value})}/></label>)}</>:<textarea aria-label={`知识点 ${index+1} 正文`} value={edit?.body??section.body} disabled={!!busy||taskBusy||task.stale} onChange={event=>changeEdit(section.id,{body:event.target.value})}/>}</div>:section.question?<QuestionAnswerVersions key={section.id} question={section.question} alternative={<AnnotationQuote quote={studyQuestionBody({...section.question,...edit?.question},'ai')} draft/>}><AnnotationQuote quote={studyQuestionBody({...section.question,...edit?.question},'primary')} draft/></QuestionAnswerVersions>:<AnnotationQuote quote={edit?.body??section.body} draft/>}
            {(task.mode==='material'||supplement)&&<div className="study-draft-meta">{task.mode==='material'&&<label className="study-destination"><span className="sr-only">收录去向</span><select aria-label={`草稿 ${index+1} 收录去向`} title={!section.question?'纯知识笔记收录到活页；题目可选择练习板块。':'选择收录去向'} value={edit?.destination??studyDestination(section)} disabled={!!busy||taskBusy||task.stale||section.review==='adopted'} onChange={event=>changeEdit(section.id,{destination:event.target.value as StudyDestination})}>{(Object.entries(studyDestinationNames) as [StudyDestination,string][]).map(([destination,label])=><option key={destination} value={destination} disabled={destination!=='notebook'&&!section.question}>{label}</option>)}</select></label>}{supplement&&<span className="study-content-origin is-supplement">AI 补充解释</span>}{task.mode==='material'&&<small>{section.review==='adopted'?'已收录':section.reviewIssue?'需要处理':'待收录'}</small>}</div>}
            <button className="study-card-source" type="button" title={supplement?'提问出处，非答案依据':referenceLocation(section.refs.find(ref=>ref.materialId===material.id)!)} onClick={()=>{const ref=section.refs.find(ref=>ref.materialId===material.id)!;onReference({...ref,anchor:ref.anchor??{quote:ref.snippet}});if(width<720)setOpen(false);}}>查看出处<ChevronRight size={13}/></button>
            {section.reviewIssue&&<p className="study-warning" role="status">{section.reviewIssue}</p>}
            {section.adopted?.map(location=><button className="study-adopted-location" aria-label={`打开活页 ${index+1}`} title={`${location.chapterTitle} / ${location.pageTitle}`} type="button" key={location.pageId} onClick={()=>onNotebook(location.pageId)}><Check size={13}/>打开活页<ChevronRight size={13}/></button>)}
            {section.practice?.collections?.map(collection=><button className="study-adopted-location" type="button" key={collection.id} onClick={()=>onPractice(section.practice!.materialId,section.practice!.section??'knowledge','file',collection.id)}><Check size={13}/>{collection.name}<ChevronRight size={13}/></button>)}
            {section.practice&&!section.practice.collections?.length&&<button className="study-adopted-location" aria-label={`打开${studyDestinationNames[section.practice.section==='papers'?'papers':section.practice.section==='mistakes'?'mistakes':'practice']} ${index+1}`} type="button" onClick={()=>onPractice(section.practice!.materialId,section.practice!.section??'knowledge')}><Check size={13}/>打开{studyDestinationNames[section.practice.section==='papers'?'papers':section.practice.section==='mistakes'?'mistakes':'practice']}<ChevronRight size={13}/></button>}
          </SpotlightCard>
        </article>;})}
      </>}
  </div>;
  const review=<>{reviewNavigation}<div className="material-review-body">
    {error&&<p className="material-study-error" role="alert">{error}</p>}{notice&&<p className="material-study-notice" role="status">{notice}</p>}
    {adopted.map(({ destination, count, collections }) => <div className="material-study-notice" key={destination}>
      <span role="status">{collections.length?`已收录 ${collections.length} 份题组到「${studyDestinationNames[destination]}」`:`已将 ${count} ${destination==='notebook'?'条笔记':'道题'}收录到「${studyDestinationNames[destination]}」`}</span>
      {collections.length?collections.map(collection=><Button size="sm" key={collection.id} onClick={()=>onPractice(collection.materialId,destination==='mistakes'?'mistakes':'knowledge','file',collection.id)}>{collection.name}</Button>):<Button size="sm" onClick={() => {
        if (destination === 'notebook') onNotebook();
        else if (destination === 'practice') onPractice(material.id, 'knowledge', 'file');
        else if (destination === 'papers') onPractice(material.id, 'papers', 'practice');
        else onPractice(material.id, 'mistakes', 'file');
      }}>{destination === 'notebook' ? '打开活页笔记' : '前往练习'}</Button>}
    </div>)}
      {editor&&editorSettings&&<form className="material-annotation-editor" onSubmit={event=>{event.preventDefault();if(editor.annotation)void perform('保存批注',saveAnnotation);else void perform('开始整理',organizeNewAnnotation);}}>
        <div><strong>{editor.annotation?'编辑原文批注':`批注 ${materialAnnotations.length+1}`}</strong><Button size="icon" variant="ghost" aria-label="取消编辑批注" onClick={cancelAnnotation}><X size={15}/></Button></div><small>{materials.find(item=>item.id===editor.materialId)?.name}</small>
        {editor.selection.kind==='region'?<>
          {(editor.selection.image||editor.annotation?.hasImage)&&<img className="annotation-crop" src={withBasePath(editor.selection.image??`/api/materials/${editor.materialId}/annotations?image=${editor.annotation!.id}`)} alt="所选原文件区域"/>}
          <details className="annotation-recognition" open={!editor.confirmed}><summary>{editor.usesSourceText?'选区文字':`识别详情${editor.confirmed?'':' · 需要核对'}`}</summary>
            <label>{editor.usesSourceText?'编辑选区文字':'核对选区文字'}<textarea aria-label={editor.usesSourceText?'编辑选区文字':'核对选区文字'} autoFocus={!!editor.annotation&&!editor.confirmed} maxLength={16000} disabled={busy==='识别选区文字'} value={editor.selection.quote} onChange={event=>setEditor({...editor,selection:{...editor.selection,quote:event.target.value},confirmed:editor.usesSourceText&&!!event.target.value.trim()})}/></label>
            {!editor.usesSourceText&&editor.selection.recognition&&<><small>图片识别 · 置信度 {Math.round(editor.selection.recognition.confidence)}%</small><blockquote>{editor.selection.recognition.ocrText||'未提取出文字，将结合选区图片理解内容。'}</blockquote></>}
            {!editor.usesSourceText&&<label className="study-check"><input type="checkbox" checked={editor.confirmed} disabled={!!busy||!editor.selection.quote.trim()&&!editor.selection.image&&!editor.annotation?.hasImage} onChange={event=>setEditor({...editor,confirmed:event.target.checked})}/>{editor.selection.quote?'确认使用当前文字':'使用选区图片进行整理'}</label>}
          </details>
        </>:<blockquote>{editor.selection.quote}</blockquote>}
        <AnnotationPresetPicker {...editorSettings} disabled={!!busy}/>
        {organizeHint&&<small>{organizeHint}</small>}
        {editor.annotation?<Button variant="primary" size="sm" disabled={!!busy||!canSaveAnnotation} type="submit">保存批注</Button>:<div className="study-organize-actions">
          <Button variant="ghost" size="sm" disabled={!!busy||!canSaveAnnotation} onClick={()=>void perform('保存批注',saveAnnotation)}>保存批注</Button>
          <Button variant="primary" size="sm" disabled={!!busy||!canQuickOrganize} type="submit">开始整理</Button>
        </div>}
      </form>}
      {!editor&&<>{materialAnnotations.length>0&&<div className="study-batch-heading"><span>当前资料</span><label><input type="checkbox" aria-label="选择全部可整理批注" disabled={!eligible.length} checked={!!eligible.length&&eligible.every(item=>selected.includes(item.id))} onChange={event=>{setResultExpanded(false);setSelected(event.target.checked?[...new Set([...selected,...eligible.map(item=>item.id)])]:selected.filter(id=>!eligible.some(item=>item.id===id)));}}/>全选</label></div>}
      {!shownAnnotations.length&&!shownResults.length&&<div className="study-empty"><Highlighter size={25}/><p>{category?`暂无${studyDestinationNames[category]}记录。`:'在原文中选中文字或框选区域，再选择收录去向。'}</p></div>}
      {shownAnnotations.map(({annotation})=>annotationCard(annotation))}
      {shownResults.map(({result,sources})=>{
        const expanded=resultExpanded&&taskId===result.id;
        return <article className="study-result-entry" key={result.id}>
          <button className="study-result-link" type="button" aria-expanded={expanded} aria-controls={expanded?`study-result-${result.id}`:undefined} onClick={()=>toggleResult(result.id)}>
            <strong>{result.mode==='material'?'整份资料整理':result.annotationIds.length>1?`题组 · ${result.annotationIds.length} 条批注`:'批注整理结果'}</strong>
            <small>{resultStatus(result)}</small>{expanded?<ChevronDown size={14}/>:<ChevronRight size={14}/>}
          </button>
          {expanded?resultDetails:resultUndo(result)}
          {sources.length>0&&<details className="study-group-sources"><summary>查看来源批注</summary>{sources.map(annotationCard)}</details>}
        </article>;
      })}
      </>}
  </div>
  {!expandedVisible&&!editor&&materialAnnotations.length>0&&<footer className="material-review-footer study-organize-footer study-list-actions">{unavailable&&<p className="study-preset-unavailable" role="status">{unavailable}</p>}<div className="study-organize-actions"><span>已选 {selectedAnnotations.length} 条</span><Button size="sm" variant="primary" disabled={!!busy||!!unavailable||!selectedAnnotations.length} onClick={()=>startOrganize({mode:'annotations',collect:true})}>{busy?<LoaderCircle size={14} className="spin"/>:<Sparkles size={14}/>}{busy==='收录批注'?'正在收录…':'收录所选批注'}</Button></div></footer>}
  {expandedVisible&&task&&!taskProtected&&(sections.some(section=>section.review!=='adopted')||canUndoCollection)&&<footer className="material-review-footer study-draft-actions" aria-label="收录操作">
    {sections.some(section=>section.review!=='adopted')&&<Button size="sm" className="study-adopt-primary" variant="primary" disabled={!!busy||taskBusy||task?.stale||!chosen.length} onClick={()=>{if(collectingToNotebook)setAdopting(true);else void perform('检查并收录',adopt);}}>
      {busy==='检查并收录'?'正在收录…':'收录所选'}
    </Button>}
    {(dirty.current||canUndoCollection)&&<div className="study-draft-secondary">
      {dirty.current&&<Button size="sm" variant="ghost" disabled={!!busy||taskBusy} onClick={()=>void perform('保存草稿',async()=>{await saveDraft();setEditingSection('');})}>保存草稿</Button>}
      {canUndoCollection&&<Button size="sm" variant="ghost" title="撤回最近一次收录，保留草稿" disabled={!!busy||taskBusy} onClick={()=>void perform('撤销收录',undoCollection)}>撤销收录</Button>}
    </div>}
  </footer>}</>;
  const notebookLocation=<><label className="study-target">收录位置<select aria-label="知识点收录位置" value={target} onChange={event=>setTarget(event.target.value)}><option value="new">新建章节与知识页</option>{notebook.data?.document.chapters.map(chapter=><option key={chapter.id} value={`chapter:${chapter.id}`}>{chapter.title} · 新建知识页</option>)}{notebook.data?.document.pages.map(page=><option key={page.id} value={`page:${page.id}`}>追加到：{page.title}</option>)}</select></label>{target==='new'&&<label className="study-target">章节名称<input value={chapterTitle} onChange={event=>setChapterTitle(event.target.value)} maxLength={80}/></label>}</>;
  return <div ref={scope} className={`material-study-reader${open&&width>=720?' has-review':''}`} style={{'--review-width':`${paneWidth}px`} as CSSProperties}>
    <div className="material-study-toolbar">
      <Button size="sm" variant={mode==='pan'?'primary':'ghost'} aria-label="浏览" aria-pressed={mode==='pan'} disabled={!!busy} onClick={()=>{cancelAnnotation();setMode(mode==='pan'?'browse':'pan');setOpen(false);}}><Hand size={16}/>浏览</Button>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild><Button size="sm" variant={mode==='region'||mode==='text'?'primary':'ghost'} aria-label="批注" aria-pressed={mode==='region'||mode==='text'} disabled={!!busy}><Highlighter size={16}/>批注<ChevronRight size={13}/></Button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content asChild side="right" align="start" sideOffset={6} collisionPadding={12}>
          <div className="material-annotation-menu">
            <DropdownMenu.RadioGroup className="material-annotation-options" value={mode} onValueChange={value=>{cancelAnnotation();setMode(value as 'region'|'text');setOpen(false);}}>
              <DropdownMenu.RadioItem value="region" asChild><Button size="sm" variant={mode==='region'?'primary':'ghost'}><Scan size={16}/>框选批注</Button></DropdownMenu.RadioItem>
              <DropdownMenu.RadioItem value="text" asChild><Button size="sm" variant={mode==='text'?'primary':'ghost'}><MessageSquarePlus size={15}/>文字批注</Button></DropdownMenu.RadioItem>
            </DropdownMenu.RadioGroup>
          </div>
        </DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root>
      {studyAction && <Button size="sm" variant="primary" disabled={!!busy || studyAction.disabled} onClick={studyAction.action}><Sparkles size={15}/>{studyAction.label}</Button>}
      {(blockedReason || (studyAction?.label === '用这份资料出题' && !access?.configured)) && <small role="status">{blockedReason || 'AI 整理暂不可用。'}</small>}<Button size="sm" variant={open?'primary':'ghost'} aria-label="学习整理" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>学习整理 <small>{reviewCount||''}</small></Button>
    </div>
    {mode!=='browse'&&<div className="material-selection-hint">{mode==='pan'?'按住鼠标左键拖动资料页面。按 Esc 退出。':mode==='text'?'拖选原文文字，再写下批注。按 Esc 退出。':'拖动框选整题、公式或图表，再写下批注。按 Esc 退出。'}<button type="button" onClick={cancelAnnotation}>{mode==='pan'?'退出拖拽':'退出批注'}</button></div>}
    {referenceStale&&<div className="material-selection-hint">引用来自旧版资料，请重新核对原文件；旧批注和草稿已保留。</div>}
    {material.extracting||report?.state==='running'||report?.state==='queued'?<div className="material-import-note" role="status"><LoaderCircle size={13} className="spin"/>正在本机读取资料并提取原题…</div>:report?.state==='failed'?<div className="material-import-note study-warning">{aiAssistantText(report.error)}<button type="button" onClick={()=>void perform('重试导入',async()=>{await request('/api/question-banks',{action:'auto-import',courseId,materialIds:[material.id],read:true});setNotice('已重新开始读取，完成后会更新导入数量。');})}>重试读取</button></div>:null}
    {previewAnnotation&&previewMaterial.id!==material.id&&<div className="material-selection-hint">预览批注出处：{previewMaterial.name}</div>}
    <div className="material-preview-scroll"><OriginalFilePreview material={previewMaterial} initialPage={previewAnnotation?.anchor.page??initialPage} studyAnnotations={{mode:previewAnnotation?'browse':mode,annotations:showAnnotations?materialAnnotations.map((item,index)=>({...item,number:index+1})).filter(item=>item.materialId===previewMaterial.id&&!item.stale):[],highlightedId:previewAnnotation?.id,pending:editor&&!editor.annotation&&editor.materialId===material.id?{...editor.selection,number:materialAnnotations.length+1}:undefined,onPick:selection=>void pick(selection),onAnnotationOpen:locate,focusAnchor:previewAnnotation?.anchor??anchor,onExit:cancelAnnotation,composer:editor&&editorSettings&&!editor.annotation&&!open&&editor.materialId===material.id?{...editorSettings,busy,error,needsReview:!editor.confirmed,canSave:canSaveAnnotation,canOrganize:canQuickOrganize,organizeHint,onOrganize:()=>void perform('开始整理',organizeNewAnnotation),onCancel:cancelAnnotation,onSave:()=>void perform('保存批注',saveAnnotation),onDetails:()=>{setOpen(true);setResultExpanded(false);}}:undefined}}/></div>
    {open&&width>=720&&<><div className="material-review-separator" role="separator" aria-label="调整资料预览和批注栏宽度" aria-orientation="vertical" aria-controls="material-review-pane" aria-valuemin={280} aria-valuemax={maxReviewWidth} aria-valuenow={paneWidth} tabIndex={0} title="左右拖动调整宽度，双击恢复" onDoubleClick={()=>resizeReview(360)} onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(event.key))return;event.preventDefault();resizeReview(event.key==='Home'?280:event.key==='End'?maxReviewWidth:event.key==='Enter'?360:paneWidth+(event.key==='ArrowLeft'?16:-16));}} onPointerDown={event=>{if(event.button!==0)return;event.preventDefault();event.currentTarget.focus();draggingReview.current=true;event.currentTarget.setPointerCapture?.(event.pointerId);}} onPointerMove={event=>{if(!draggingReview.current||!scope.current)return;resizeReview(scope.current.getBoundingClientRect().right-event.clientX-6);}} onPointerUp={event=>{draggingReview.current=false;event.currentTarget.releasePointerCapture?.(event.pointerId);}} onPointerCancel={()=>{draggingReview.current=false;}} onLostPointerCapture={()=>{draggingReview.current=false;}}><span/></div><aside id="material-review-pane" className="material-review-pane" aria-label="学习整理"><header><strong>学习整理</strong><Button size="icon" variant="ghost" aria-label="关闭审核栏" onClick={()=>setOpen(false)}><X size={17}/></Button></header>{review}</aside></>}
    <Dialog.Root open={open&&width<720} onOpenChange={setOpen}><Dialog.Portal><Dialog.Overlay className="material-review-overlay"/><Dialog.Content className="material-review-pane material-review-floating" onOpenAutoFocus={event=>{if(editor)event.preventDefault();}}><header><Dialog.Title>学习整理</Dialog.Title><Dialog.Close asChild><Button variant="ghost" size="icon" aria-label="关闭审核栏"><X size={17}/></Button></Dialog.Close></header><Dialog.Description className="sr-only">核对原文批注和 AI 整理草稿，审核后收录到所选位置。</Dialog.Description>{review}</Dialog.Content></Dialog.Portal></Dialog.Root>
    <Modal open={!!consent} onOpenChange={value=>{if(!value&&!busy)setConsent(null);}} title={consent?.collect?'确认收录批注':consent?.routing==='auto'?'整理这份资料':'生成整理草稿'} description={consent?.collect?(consentNeedsAI?'选中的内容将发送给 AI 处理，检查通过后直接收录。':'所选内容检查通过后直接收录。'):consent?.routing==='auto'?'先生成草稿，核对并确认后再收录。':'核对草稿后，再收录到所选位置。'} error={error}>
      {consent&&<>
        <dl className="study-consent-summary"><div><dt>整理范围</dt><dd>{consent.mode==='annotations'?`已选 ${consent.annotationIds.length} 条批注`:'整份资料'}<ul className="study-consent-files">{consent.names.map((name,index)=><li key={`${name}-${index}`}>{name}</li>)}</ul></dd></div><div><dt>整理方式</dt><dd>{consent.routing==='auto'?<><span>自动识别知识与题目</span><small>知识点可收录到活页笔记，题目可收录到知识点巩固。</small></>:(consent.groups??[consent]).map((group,index)=><span key={index}>{group.annotationDestination?annotationDestinationNames[group.annotationDestination]:studyPresets[group.preset].label}{group.annotationAnswers&&<small> · AI 补充答案与解析</small>}{consent.groups&&<small> · {group.annotationIds.length} 条批注</small>}</span>)}</dd></div></dl>
        {consent.routing==='auto'&&<div className="study-supplement-setting"><div><strong>AI 补充答案与解析</strong><p id={supplementDescriptionId}>{consentQuestions.length?missingAnswers?`已识别 ${consentQuestions.length} 道题，其中 ${missingAnswers} 道缺少答案。是否允许 AI 补充？`:'已识别的题目均有答案，无需补充。':'题目缺少答案时，是否允许 AI 补充？'}</p><small>仅补充缺少答案的题目，保留已有答案，并标注 AI 来源。</small></div><button className="study-supplement-toggle" type="button" role="switch" aria-label="AI 补充答案与解析" aria-describedby={supplementDescriptionId} aria-checked={supplementAnswers} disabled={!!busy||consentBlocked} onClick={()=>setSupplementAnswers(value=>!value)}><span aria-hidden="true"/></button></div>}
        {consent.chooseLocation&&notebookLocation}
        {consentBlocked&&<p className="study-warning">{access&&consent.materialIds.some(id=>access.withheldMaterials?.includes(id))?'相关资料有未交卷考试，交卷后再整理。':'AI 整理暂不可用，请稍后重试。'}</p>}
      </>}
      <div className="modal-footer"><Button disabled={!!busy} onClick={()=>setConsent(null)}>取消</Button><Button variant="primary" disabled={!!busy||consentBlocked||!!consent?.chooseLocation&&!notebook.data} onClick={()=>{if(consent)void perform(consent.collect?'收录批注':'生成整理草稿',()=>consent.collect?collectAnnotations(consent):organize(consent));}}>{busy?'正在提交…':consent?.collect?'确认并收录':consent?.routing==='auto'?'开始整理':'同意并生成草稿'}</Button></div>
    </Modal>
    <Modal open={adopting} onOpenChange={setAdopting} title="选择活页收录位置" description="所选内容检查通过后，会保存到各自的收录位置。" error={error}>{notebookLocation}<div className="modal-footer"><Button disabled={!!busy} onClick={()=>setAdopting(false)}>取消</Button><Button variant="primary" disabled={!!busy||!notebook.data||taskProtected||!chosen.length} onClick={()=>void perform('检查并收录',adopt)}>{busy?'正在检查并收录…':'确认收录'}</Button></div></Modal>
  </div>;
}
