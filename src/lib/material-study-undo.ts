import type { Prisma } from '@prisma/client';
import { hashContent } from './generation';
import { emptyNotebook } from './notebook';
import { checkpointNotebook } from './notebook-store';

type CollectionKey = { sourceMaterialId: string; destination: string; key: string };
type Scope = { notebook: boolean; collections: CollectionKey[]; bankMaterials: string[]; wrongRefs: string[] };

export async function readCollectionState(tx: Prisma.TransactionClient, courseId: string, scope: Scope) {
  const notebook = scope.notebook ? await tx.notebook.findUnique({where:{courseId},select:{content:true,revision:true}}) : null;
  const version = scope.notebook ? await tx.version.findFirst({where:{courseId},orderBy:{number:'desc'},select:{number:true,title:true,content:true,sourceIds:true}}) : null;
  const collections = scope.collections.length ? await tx.practiceCollection.findMany({
    where:{courseId,OR:scope.collections},orderBy:{id:'asc'},select:{id:true,content:true,count:true,name:true},
  }) : [];
  const banks = scope.bankMaterials.length ? await tx.originalQuestionBank.findMany({
    where:{courseId,materialId:{in:scope.bankMaterials}},orderBy:{id:'asc'},select:{id:true,content:true,revision:true},
  }) : [];
  const wrong = scope.wrongRefs.length ? await tx.practiceQuestionState.findMany({
    where:{courseId,refKey:{in:scope.wrongRefs}},orderBy:{id:'asc'},select:{id:true,manualWrong:true,consolidatedAt:true,revision:true},
  }) : [];
  return {notebook,version,collections,banks,wrong:wrong.map(item=>({...item,consolidatedAt:item.consolidatedAt?.toISOString()??null}))};
}

type CollectionState = Awaited<ReturnType<typeof readCollectionState>>;
export type CollectionUndo = {
  sectionIds: string[];
  scope: Scope;
  before: CollectionState;
  afterFingerprint: string;
};

export function collectionStateFingerprint(state: CollectionState) {
  return hashContent(JSON.stringify(state));
}

export async function restoreCollectionState(tx: Prisma.TransactionClient, courseId: string, undo: CollectionUndo) {
  const current = await readCollectionState(tx,courseId,undo.scope);
  if(collectionStateFingerprint(current)!==undo.afterFingerprint)throw new Error('收录位置已有新改动，无法自动撤销。草稿和收录内容已保留。');
  const {before} = undo;
  const createdCollectionIds=current.collections.filter(item=>!before.collections.some(old=>old.id===item.id)).map(item=>item.id);
  if(createdCollectionIds.length){
    const used=await tx.originalPracticeSession.findFirst({where:{courseId,OR:createdCollectionIds.map(id=>({content:{contains:`"collectionId":"${id}"`}}))},select:{id:true}});
    if(used)throw new Error('这次收录的题组已有练习记录，无法自动撤销。');
    await tx.practiceCollection.deleteMany({where:{courseId,id:{in:createdCollectionIds}}});
  }
  for(const {id,content,count} of before.collections){
    if(current.collections.find(item=>item.id===id)?.content!==content)await tx.practiceCollection.update({where:{id},data:{content,count}});
  }
  const newBankIds=current.banks.filter(item=>!before.banks.some(old=>old.id===item.id)).map(item=>item.id);
  if(newBankIds.length)await tx.originalQuestionBank.deleteMany({where:{courseId,id:{in:newBankIds}}});
  for(const {id,content} of before.banks){
    if(current.banks.find(item=>item.id===id)?.content!==content)await tx.originalQuestionBank.update({where:{id},data:{content,revision:{increment:1}}});
  }
  const newWrongIds=current.wrong.filter(item=>!before.wrong.some(old=>old.id===item.id)).map(item=>item.id);
  if(newWrongIds.length)await tx.practiceQuestionState.deleteMany({where:{courseId,id:{in:newWrongIds}}});
  for(const {id,manualWrong,consolidatedAt} of before.wrong){
    await tx.practiceQuestionState.update({where:{id},data:{manualWrong,consolidatedAt,revision:{increment:1}}});
  }
  if(current.notebook){
    await tx.notebook.update({where:{courseId},data:{content:before.notebook?.content??JSON.stringify(emptyNotebook()),revision:{increment:1}}});
    await checkpointNotebook(courseId,'撤销资料收录',tx);
  }
  if(current.version&&current.version.number!==before.version?.number){
    await tx.version.create({data:{courseId,number:current.version.number+1,title:before.version?.title??current.version.title,content:before.version?.content??'[]',sourceIds:before.version?.sourceIds??'[]',summary:'撤销资料收录'}});
  }
}
