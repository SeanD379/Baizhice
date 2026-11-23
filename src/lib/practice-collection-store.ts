import { createHash } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { PracticeCollection as CollectionRow, Prisma } from '@prisma/client';
import { db } from './db';
import { readExamProtection } from './exam-protection';
import { readExtraction } from './extraction';
import type { CollectionDestination, PracticeCollection, PracticeCollectionConflict, PracticeCollectionSummary } from './practice-collections';
import { parseOriginalQuestions } from './question-bank';
import type { OriginalQuestion } from './question-bank-types';

const available = { excluded: false, status: { not: 'review' }, conflictResolution: null };
const sourceError = '原资料已变化或无法访问，请重新核对。';
const collectionError = '所选汇总文档不属于当前课程或去处。';
const examError = '这份资料有未交卷考试，请先交卷，再继续复习。';
type CollectionScope = { courseId: string; sourceMaterialId: string; destination: CollectionDestination };
type SourceMaterial = { id: string; name: string; hash: string };

type SummaryRow = Pick<CollectionRow, 'id' | 'sourceMaterialId' | 'name' | 'count' | 'ordinal' | 'createdAt' | 'destination'>;
function summary(row: SummaryRow): PracticeCollectionSummary {
  const { id, sourceMaterialId, name, count, ordinal, createdAt, destination } = row;
  return { id, sourceMaterialId, name, count, ordinal, createdAt: createdAt.toISOString(), destination: destination as CollectionDestination };
}
function collectionContent(row:CollectionRow):{questions:OriginalQuestion[];annotationRevision?:number} {
  const content=JSON.parse(row.content) as OriginalQuestion[]|{questions:OriginalQuestion[];annotationRevision?:number};
  return Array.isArray(content)?{questions:content}:content;
}
function detail(row: CollectionRow): PracticeCollection {
  return { ...summary(row), questions: collectionContent(row).questions };
}
async function requireSource(tx: Prisma.TransactionClient, { courseId, sourceMaterialId }: Pick<CollectionScope, 'courseId' | 'sourceMaterialId'>) {
  const material = await tx.material.findFirst({ where: { id: sourceMaterialId, courseId, ...available }, select: { id: true, name: true, hash: true } });
  if (!material) throw new Error(sourceError);
  return material;
}
function assertUnprotected(protectedIds: string[], sourceMaterialId: string, questions: OriginalQuestion[]) {
  if (protectedIds.includes(sourceMaterialId) || questions.some(question => question.answerRefs?.some(ref => protectedIds.includes(ref.materialId)))) throw new Error(examError);
}

async function sourceOrder(material: SourceMaterial, questions: OriginalQuestion[], questionRanks?: ReadonlyMap<string, number>) {
  let ranks: ReadonlyMap<string, number>;
  if (questionRanks && questions.every(question => questionRanks.has(question.id))) {
    ranks = questionRanks;
  } else {
    const extraction = await readExtraction(material.id);
    ranks = new Map((extraction ? parseOriginalQuestions(material, extraction.pages) : []).map((question, index) => [question.id, index]));
  }
  const position = ({ id, number, sources }: OriginalQuestion) => {
    const matched = /:s(\d+):p(\d+):q/.exec(id);
    return { section: Number(matched?.[1] ?? 0), page: Number(matched?.[2] ?? sources[0]?.page ?? 0), number };
  };
  return questions.sort((left, right) => {
    const l = position(left), r = position(right);
    return (ranks.get(left.id) ?? Infinity) - (ranks.get(right.id) ?? Infinity)
      || l.section - r.section || l.page - r.page || l.number.localeCompare(r.number, 'zh-CN', { numeric: true });
  });
}

async function createCollection(tx: Prisma.TransactionClient, scope: CollectionScope, material: SourceMaterial, key: string, questions: OriginalQuestion[], sourceName = material.name, annotationRevision?:number) {
  const latest = await tx.practiceCollection.findFirst({ where: scope, orderBy: { ordinal: 'desc' }, select: { ordinal: true } });
  const ordinal = (latest?.ordinal ?? 0) + 1;
  const extension = path.extname(sourceName);
  const stem = sourceName.slice(0, sourceName.length - extension.length);
  const name = ordinal === 1 ? sourceName : `${stem}（${ordinal}）${extension}`;
  return tx.practiceCollection.create({ data: { ...scope, sourceHash: material.hash, key, ordinal, name, count: questions.length, content: JSON.stringify(annotationRevision===undefined?questions:{questions,annotationRevision}) } });
}

export async function upsertAnnotationCollection(tx: Prisma.TransactionClient, input: CollectionScope & { sourceName: string; annotationId: string; annotationRevision?:number; questions: OriginalQuestion[]; questionRanks?: ReadonlyMap<string, number> }): Promise<PracticeCollectionSummary> {
  const { courseId, sourceMaterialId, destination, annotationId, annotationRevision, sourceName, questions, questionRanks } = input;
  const scope = { courseId, sourceMaterialId, destination };
  if (!questions.length || questions.some(question => question.materialId !== sourceMaterialId || question.origin !== 'original')) throw new Error('汇总文档仅可收录当前资料的原题。');
  const material = await requireSource(tx, scope);
  const { withheldMaterials } = await readExamProtection(courseId, tx);
  assertUnprotected(withheldMaterials, sourceMaterialId, questions);
  const key = `annotation:${annotationId}`;
  const existing = await tx.practiceCollection.findUnique({ where: { courseId_sourceMaterialId_destination_key: { ...scope, key } } });
  if (existing && existing.sourceHash !== material.hash) throw new Error(sourceError);
  const saved=existing?collectionContent(existing):undefined;
  const retained=saved&&(annotationRevision===undefined||annotationRevision===saved.annotationRevision)?saved.questions:[];
  const byId = new Map([...retained, ...questions].map(question => [question.id, question]));
  const ordered = await sourceOrder(material, [...byId.values()], questionRanks);
  if (existing) {
    const content = JSON.stringify(annotationRevision===undefined?ordered:{questions:ordered,annotationRevision});
    return summary(content === existing.content ? existing : await tx.practiceCollection.update({ where: { id: existing.id }, data: { count: ordered.length, content } }));
  }
  return summary(await createCollection(tx, scope, material, key, ordered, sourceName, annotationRevision));
}

export async function listPracticeCollections(courseId: string, destination: CollectionDestination) {
  const { withheldMaterials } = await readExamProtection(courseId);
  const rows = await db.practiceCollection.findMany({
    where: { courseId, destination, sourceMaterialId: { notIn: withheldMaterials }, sourceMaterial: { courseId, ...available } },
    select: { id: true, sourceMaterialId: true, destination: true, name: true, count: true, ordinal: true, createdAt: true, sourceHash: true, sourceMaterial: { select: { hash: true } } },
    orderBy: [{ createdAt: 'desc' }, { ordinal: 'desc' }],
  });
  return rows.filter(row => row.sourceHash === row.sourceMaterial.hash).map(summary);
}

export async function getPracticeCollection(courseId: string, id: string, destination?: CollectionDestination, tx?: Prisma.TransactionClient): Promise<PracticeCollection> {
  if (!tx) return db.$transaction(client => getPracticeCollection(courseId, id, destination, client));
  const row = await tx.practiceCollection.findFirst({ where: { id, courseId, destination } });
  if (!row) throw new Error(collectionError);
  const material = await requireSource(tx, row);
  if (material.hash !== row.sourceHash) throw new Error(sourceError);
  const collection = detail(row);
  const { withheldMaterials } = await readExamProtection(courseId, tx);
  assertUnprotected(withheldMaterials, row.sourceMaterialId, collection.questions);
  return collection;
}

const normalize = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ');
function normalizedAnswer(question: OriginalQuestion, value=question.answer) {
  const answer = normalize(value);
  if (['single', 'multiple'].includes(question.kind)) {
    const labels = answer.normalize('NFKC').toUpperCase();
    if (/^[A-H\s,、;]+$/.test(labels)) return [...new Set(labels.replace(/[\s,、;]/g, ''))].sort().join('');
  }
  if (question.kind === 'judge') {
    if (/^(正确|对|是|√|true)$/i.test(answer)) return 'true';
    if (/^(错误|错|否|×|false)$/i.test(answer)) return 'false';
  }
  return answer;
}
const questionShape = (question: OriginalQuestion) => [question.kind, normalize(question.prompt), normalize(question.context), question.options.map(option => [option.label, normalize(option.text)]), question.media?.map(item => item.url) ?? []];
const distinct = <T,>(items: T[]) => [...new Map(items.map(item => [JSON.stringify(item), item])).values()];

function reconcile(versions: PracticeCollectionConflict['versions'], choice?: string) {
  const hasPrimary=versions.some(({question})=>question.answerSource!=='ai'&&question.answer.trim());
  const questions=versions.map(({question})=>{
    if(!hasPrimary||question.answerSource!=='ai'||!question.answer.trim())return question;
    const aiExplanation=question.explanationSource==='ai'?question.explanation:'';
    return {...question,answer:'',answerSource:'none' as const,answerRefs:undefined,explanation:aiExplanation?'':question.explanation,explanationSource:undefined,criteria:[],aiAlternative:question.aiAlternative??{answer:question.answer,explanation:aiExplanation}};
  });
  const [first] = questions;
  if(questions.length===1)return first;
  const textConflict = questions.some(question => !isDeepStrictEqual(questionShape(first), questionShape(question)));
  const answers = new Set(questions.map(question=>normalizedAnswer(question)).filter(Boolean));
  const explanations = new Set(questions.map(question => normalize(question.explanation)).filter(Boolean));
  const aiAnswers=new Set(questions.flatMap(question=>question.aiAlternative?[normalizedAnswer(question,question.aiAlternative.answer)]:[]).filter(Boolean));
  const aiExplanations=new Set(questions.flatMap(question=>question.aiAlternative?[normalize(question.aiAlternative.explanation)]:[]).filter(Boolean));
  const aiConflict=aiAnswers.size>1||aiExplanations.size>1;
  const hasConflict=textConflict||answers.size>1||explanations.size>1||aiConflict;
  const selected=hasConflict&&choice?questions[versions.findIndex(version=>version.collectionId===choice)]:undefined;
  if (hasConflict && !selected) return null;
  const base = selected ?? first;
  const matching = questions.filter(question => isDeepStrictEqual(questionShape(base), questionShape(question)));
  const compatible = matching.filter(question => {
    const answer = normalizedAnswer(question), explanation = normalize(question.explanation);
    return (!answer || !base.answer.trim() || answer === normalizedAnswer(base)) && (!explanation || !base.explanation.trim() || explanation === normalize(base.explanation));
  });
  const answer = base.answer.trim() || answers.size > 1 ? base : compatible.find(question => question.answer.trim()) ?? base;
  const explanation = base.explanation.trim() || explanations.size > 1 ? base : compatible.find(question => question.explanation.trim()) ?? base;
  const contributing = compatible.filter(question => (!question.answer.trim() || normalizedAnswer(question) === normalizedAnswer(answer)) && (!question.explanation.trim() || normalize(question.explanation) === normalize(explanation.explanation)));
  const answerRefs = distinct(contributing.flatMap(question => question.answerRefs ?? []));
  const otherAI=contributing.find(question=>question.aiAlternative?.explanation)?.aiAlternative??contributing.find(question=>question.aiAlternative)?.aiAlternative;
  const aiAlternative=aiConflict?base.aiAlternative:base.aiAlternative?{...base.aiAlternative,explanation:base.aiAlternative.explanation||otherAI?.explanation||''}:otherAI;
  return {
    ...base, aiAlternative, answer: answer.answer, answerSource: answer.answerSource, explanation: explanation.explanation, explanationSource: explanation.explanationSource,
    sources: distinct(matching.flatMap(question => question.sources)), answerRefs: answerRefs.length ? answerRefs : undefined,
    topics: distinct(contributing.flatMap(question => question.topics)), criteria: distinct(contributing.flatMap(question => question.criteria)),
    warnings: distinct(contributing.flatMap(question => question.warnings)),
  };
}

export async function mergePracticeCollections(courseId: string, destination: CollectionDestination, collectionIds: string[], choices: Record<string, string> = {}): Promise<{ collection: PracticeCollection } | { conflicts: PracticeCollectionConflict[] }> {
  const ids = [...new Set(collectionIds)];
  if (ids.length < 2) throw new Error('请选择至少两份汇总文档。');
  return db.$transaction(async tx => {
    const rows = await tx.practiceCollection.findMany({ where: { courseId, destination, id: { in: ids } }, orderBy: { ordinal: 'asc' } });
    if (rows.length !== ids.length) throw new Error(collectionError);
    const { sourceMaterialId } = rows[0];
    if (rows.some(row => row.sourceMaterialId !== sourceMaterialId)) throw new Error('只能合并同一资料、同一去处的汇总文档。');
    const scope = { courseId, destination, sourceMaterialId };
    const material = await requireSource(tx, scope);
    if (rows.some(row => row.sourceHash !== material.hash)) throw new Error(sourceError);
    const documents = rows.map(detail);
    const { withheldMaterials } = await readExamProtection(courseId, tx);
    assertUnprotected(withheldMaterials, sourceMaterialId, documents.flatMap(collection => collection.questions));
    const versions = new Map<string, PracticeCollectionConflict['versions']>();
    for (const collection of documents) for (const question of collection.questions) {
      const version = { collectionId: collection.id, collectionName: collection.name, question };
      const existing = versions.get(question.id);
      if (existing) existing.push(version);
      else versions.set(question.id, [version]);
    }
    for (const [questionId, collectionId] of Object.entries(choices)) {
      if (!versions.get(questionId)?.some(version => version.collectionId === collectionId) || reconcile(versions.get(questionId)!)) throw new Error('请选择冲突题目所显示的版本。');
    }
    const questions: OriginalQuestion[] = [];
    const conflicts: PracticeCollectionConflict[] = [];
    for (const [questionId, candidates] of versions) {
      const question = reconcile(candidates, Object.hasOwn(choices, questionId) ? choices[questionId] : undefined);
      if (question) questions.push(question);
      else conflicts.push({ questionId, versions: candidates });
    }
    if (conflicts.length) return { conflicts };
    const key = `merge:${createHash('sha256').update(JSON.stringify([rows.map(row => [row.id, row.content]), Object.entries(choices).sort()])).digest('hex')}`;
    const existing = await tx.practiceCollection.findUnique({ where: { courseId_sourceMaterialId_destination_key: { ...scope, key } } });
    const row = existing ?? await createCollection(tx, scope, material, key, await sourceOrder(material, questions));
    return { collection: detail(row) };
  });
}
