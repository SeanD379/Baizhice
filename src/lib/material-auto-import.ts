import { mkdir,readFile,writeFile,rename,rm } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { db,getDataDir } from './db';
import { readExtraction,extractMaterial } from './extraction';
import { prepareQuestionBanks } from './question-bank-store';
export type QuestionImportReport={materialId:string;sourceHash:string;state:'queued'|'running'|'ready'|'failed';total:number;originalAnswers:number;needsReview:number;error:string;updatedAt:string};
const runtime=(globalThis as unknown as {materialImportRuntime?:{queued:Map<string,()=>Promise<void>>;active:Set<string>}}).materialImportRuntime??={queued:new Map<string,()=>Promise<void>>(),active:new Set()};
const jobKey=(id:string)=>JSON.stringify([getDataDir(),id]);
async function writeReport(report: QuestionImportReport) {
  const directory = path.join(getDataDir(), 'question-imports');
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${report.materialId}.json`);
  const temporary = `${file}.${randomUUID()}.tmp`;
  const retryDelays = [25, 50, 100];
  try {
    await writeFile(temporary, JSON.stringify(report), 'utf8');
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temporary, file);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt >= retryDelays.length || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) throw error;
        await delay(retryDelays[attempt]);
      }
    }
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}
export async function questionImportReports(courseId:string){const directory=path.join(getDataDir(),'question-imports'),materials=await db.material.findMany({where:{courseId}});return (await Promise.all(materials.map(async material=>{try{const report:QuestionImportReport=JSON.parse(await readFile(path.join(directory,`${material.id}.json`),'utf8'));if(report.sourceHash!==material.hash)return null;if(['queued','running'].includes(report.state)&&!runtime.active.has(jobKey(material.id))&&!runtime.queued.has(jobKey(material.id)))return {...report,state:'failed' as const,error:'上次读取已中断，可以重试。'};return report;}catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return null;throw error;}}))).filter((item):item is QuestionImportReport=>!!item);}
async function runImport(materialId:string,read:boolean){const material=await db.material.findUnique({where:{id:materialId}});if(!material||material.excluded||material.conflictResolution||material.status==='review')return;const base={materialId,sourceHash:material.hash,total:0,originalAnswers:0,needsReview:0,updatedAt:new Date().toISOString()};await writeReport({...base,state:'running',error:''});try{let extraction=await readExtraction(material.id);if(read&&!extraction)extraction=await extractMaterial(material);if(!extraction)throw new Error('尚未提取文字，请先读取原文件。');while(read&&extraction.continuation?.hasMore){const next=extraction.continuation.nextSource;extraction=await extractMaterial(material,{continue:true});if(extraction.continuation?.hasMore&&extraction.continuation.nextSource===next)throw new Error('原文读取尚有未完成范围，请核对后重试。');}const bank=(await prepareQuestionBanks(material.courseId,[material.id],true))[0];await writeReport({...base,state:'ready',total:bank.questions.length,originalAnswers:bank.questions.filter(question=>question.answerSource==='original').length,needsReview:bank.questions.filter(question=>question.kind==='unknown'||question.warnings.some(warning=>/提取存在|层级不明确|图表|不完整/.test(warning))).length,error:bank.error,updatedAt:new Date().toISOString()});}catch(error){await writeReport({...base,state:'failed',error:error instanceof Error?error.message:'原题导入失败，可重试。',updatedAt:new Date().toISOString()});}}
function drain(){for(const [key,run] of runtime.queued){if(runtime.active.size>=1)break;runtime.queued.delete(key);runtime.active.add(key);void run().catch(error=>console.error('Material import:',error)).finally(()=>{runtime.active.delete(key);drain();});}}
export function queueMaterialImport(materialId:string,read=false){const key=jobKey(materialId);if(runtime.active.has(key)||runtime.queued.has(key))return;runtime.queued.set(key,AsyncLocalStorage.bind(()=>runImport(materialId,read)));drain();}
