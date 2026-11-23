import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { withBasePath } from './base-path';
import { dataDir, db, getDataDir } from './db';
import { isExtracting, readExtraction } from './extraction';
import type { Extraction } from './extraction-types';
import { listQuestionBanks, questionBankSourceHash } from './question-bank-store';
import type { OriginalQuestion } from './question-bank-types';

type Assignment = {
  title: string;
  materialId: string;
  mime: string;
  size: number;
  hash: string;
  extraction: Extraction;
  questions: OriginalQuestion[];
};

function assignmentDirectory(token: string) {
  return path.join(dataDir, 'practice-assignments', token);
}

async function readAssignment(token: string): Promise<Assignment | null> {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  try {
    return JSON.parse(await readFile(path.join(assignmentDirectory(token), 'assignment.json'), 'utf8')) as Assignment;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw new Error('练习暂时无法读取，请稍后重试。');
  }
}

export async function readPracticeAssignmentSummary(token: string) {
  const assignment = await readAssignment(token);
  return assignment ? { title: assignment.title, questionCount: assignment.questions.length } : null;
}

export async function publishPracticeAssignment(courseId: string, bankId: string, revision: number) {
  const bank = (await listQuestionBanks(courseId, true)).find(candidate => candidate.id === bankId);
  if (!bank || bank.revision !== revision || bank.stale || bank.state === 'processing' || isExtracting(bank.materialId)) {
    throw new Error('题目或资料已更新，请重新读取并核对后发布。');
  }
  const material = await db.material.findFirst({
    where: { id: bank.materialId, courseId, excluded: false, conflictResolution: null, status: { notIn: ['review', 'conflict'] } },
  });
  const extraction = material && await readExtraction(material.id);
  if (!material || !extraction || questionBankSourceHash(extraction, material.hash) !== bank.sourceHash) {
    throw new Error('资料已更新，请重新读取并核对后发布。');
  }
  if (extraction.continuation?.hasMore || extraction.continuation?.blockedSource) {
    throw new Error('原卷还有未读取的内容，请继续读取并核对后发布。');
  }
  const questions = bank.questions.filter(question => question.origin === 'original');
  if (!questions.length || questions.some(question => !question.answer.trim() || question.answerSource === 'none')) {
    throw new Error('请核对题目并补齐每道原题的参考答案后发布。');
  }
  if (questions.some(question => question.answerRefs?.some(reference => reference.materialId !== material.id))) {
    throw new Error('请将参考答案与试卷整理到同一份资料后发布。');
  }
  const token = randomUUID().replaceAll('-', '');
  const directory = assignmentDirectory(token);
  const pending = directory + '.pending';
  const assignment: Assignment = {
    title: material.name, materialId: material.id, mime: material.mime, size: material.size,
    hash: material.hash, extraction, questions: questions.map(({ answerGeneration, ...question }) => question),
  };
  await mkdir(pending, { recursive: true });
  await copyFile(material.filePath, path.join(pending, 'original'));
  await writeFile(path.join(pending, 'assignment.json'), JSON.stringify(assignment), 'utf8');
  await rename(pending, directory);
  return { token };
}

export async function claimPracticeAssignment(token: string) {
  const assignment = await readAssignment(token);
  if (!assignment) throw new Error('练习链接已失效或不存在。');
  const courseId = `assignment-${token}`;
  const materialId = `${courseId}-source`;
  const target = { courseId, materialId };
  if (await db.material.findFirst({ where: { id: materialId, courseId } })) return target;

  const uploadDir = path.join(getDataDir(), 'uploads');
  const extractionDir = path.join(getDataDir(), 'extractions');
  await Promise.all([mkdir(uploadDir, { recursive: true }), mkdir(extractionDir, { recursive: true })]);
  const filePath = path.join(uploadDir, materialId + path.extname(assignment.title));
  const extractionPath = path.join(extractionDir, materialId + '.json');
  const temporary = '.' + randomUUID() + '.tmp';
  await copyFile(path.join(assignmentDirectory(token), 'original'), filePath + temporary);
  await writeFile(extractionPath + temporary, JSON.stringify(assignment.extraction), 'utf8');
  await rename(filePath + temporary, filePath);
  await rename(extractionPath + temporary, extractionPath);

  const sourceHash = questionBankSourceHash(assignment.extraction, assignment.hash);
  const sourceAssets = withBasePath(`/api/materials/${encodeURIComponent(assignment.materialId)}/assets?`);
  const copiedAssets = withBasePath(`/api/materials/${encodeURIComponent(materialId)}/assets?`);
  const questions = assignment.questions.map(question => ({
    ...question,
    materialId,
    media: question.media?.map(item => ({ ...item, url: item.url.replace(sourceAssets, copiedAssets) })),
    answerRefs: question.answerRefs?.map(reference => ({ ...reference, materialId })),
  }));
  await db.$transaction(async tx => {
    await tx.course.upsert({ where: { id: courseId }, create: { id: courseId, name: assignment.title }, update: {} });
    await tx.material.upsert({
      where: { id: materialId }, update: {},
      create: {
        id: materialId, courseId, filePath, name: assignment.title, mime: assignment.mime, size: assignment.size,
        hash: assignment.hash, chapter: '历年套卷', status: 'extracted', origin: '教师发布 · 领取练习',
      },
    });
    await tx.originalQuestionBank.upsert({
      where: { materialId_sourceHash: { materialId, sourceHash } }, update: {},
      create: {
        courseId, materialId, sourceHash,
        content: JSON.stringify({ name: assignment.title, materialHash: assignment.hash, state: 'ready', questions, progress: { done: questions.length, total: questions.length }, error: '' }),
      },
    });
  });
  return target;
}
