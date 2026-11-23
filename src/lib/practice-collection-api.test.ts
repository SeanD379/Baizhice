import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { OriginalQuestion } from './question-bank-types';

vi.mock('./db', async () => {
  const { PrismaClient } = await import('@prisma/client');
  const { mkdir, mkdtemp } = await import('node:fs/promises');
  const root = 'tmp';
  await mkdir(root, { recursive: true });
  const path = await import('node:path');
  const dataDir = path.resolve(await mkdtemp(`${root}/lms-practice-collections-`));
  const authDb = new PrismaClient({ datasourceUrl: `file:${path.join(dataDir, 'test.db').replaceAll('\\', '/')}` });
  const { workspaceContext } = await import('./workspace-context');
  const db = new Proxy(authDb, { get(target, property) { const client = workspaceContext.getStore()?.db ?? target; return Reflect.get(client, property, client); } });
  return { db, authDb, dataDir, getDataDir: () => workspaceContext.getStore()?.dataDir ?? dataDir };
});

import { db, dataDir } from './db';
import { GET, POST } from '../app/api/practice-collections/route';
import { upsertAnnotationCollection } from './practice-collection-store';
import { createGuestSession, guestCookieName, readGuestSession } from './guest-session';
import { parseOriginalQuestions } from './question-bank';
import { learningWorkspace } from './workspace-scope';

const courseId = 'course';
const sourceMaterialId = 'source';
const sourceName = '课堂练习.docx';
const api = 'http://127.0.0.1:4175/api/practice-collections';
function question(number: string, additions: Partial<OriginalQuestion> = {}): OriginalQuestion {
  return { id: `${sourceMaterialId}:s0:p1:q${number}`, materialId: sourceMaterialId, number, section: '一、单选题', kind: 'single', prompt: `${number}. 选择正确答案`, context: '', options: [{ label: 'A', text: '甲' }, { label: 'B', text: '乙' }], sources: [{ page: 1, name: sourceName, snippet: `题 ${number}`, location: 'paragraph' }], topics: [], answer: '', answerSource: 'none', explanation: '', criteria: [], warnings: [], origin: 'original', ...additions };
}
const save = (annotationId: string, questions: OriginalQuestion[], destination: 'knowledge' | 'mistakes' = 'knowledge', source = sourceMaterialId) =>
  db.$transaction(tx => upsertAnnotationCollection(tx, { courseId, sourceMaterialId: source, sourceName, annotationId, questions, destination }));
const get = (id?: string, course = courseId, destination = 'knowledge') => GET(new Request(`${api}?courseId=${course}&destination=${destination}${id ? `&id=${id}` : ''}`));
const merge = (collectionIds: string[], choices?: Record<string, string>, origin?: string) => POST(new Request(api, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin, host: '127.0.0.1:4175' } : {}) }, body: JSON.stringify({ courseId, destination: 'knowledge', collectionIds, choices }) }));

beforeAll(async () => {
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'db', 'push', '--skip-generate'], { env: { ...process.env, DATABASE_URL: `file:${path.join(dataDir, 'test.db').replaceAll('\\', '/')}` }, stdio: 'pipe' });
  await db.course.createMany({ data: [{ id: courseId, name: '课程' }, { id: 'other', name: '其他课程' }] });
  await db.material.createMany({ data: [sourceMaterialId, 'other-source'].map(id => ({ id, courseId, name: sourceName, hash: id, mime: 'application/test', size: 1, filePath: 'unused', origin: 'test' })) });
});
afterAll(async () => { await db.$disconnect(); await rm(dataDir, { recursive: true, force: true }); });

it('assigns independent source and destination ordinals and preserves previously adopted questions on annotation replay', async () => {
  const first = await save('annotation-1', [question('3')]);
  const second = await save('annotation-2', [question('2')]);
  const mistakes = await save('annotation-1', [question('3')], 'mistakes');
  const other = await save('annotation-3', [question('1', { materialId: 'other-source' })], 'knowledge', 'other-source');
  expect([first.name, second.name, mistakes.name, other.name]).toEqual([sourceName, '课堂练习（2）.docx', sourceName, sourceName]);
  const replay = await save('annotation-1', [question('1')]);
  expect(replay).toMatchObject({ id: first.id, count: 2, ordinal: 1 });
  expect((await (await get(first.id)).json()).collection.questions.map((item: OriginalQuestion) => item.number)).toEqual(['1', '3']);
  expect(await (await get()).json()).toMatchObject({ collections: expect.arrayContaining([expect.objectContaining({ id: first.id, count: 2 })]) });
});

it('retains source documents while merging complementary answers, explanations and references in source order', async () => {
  const ref = { materialId: sourceMaterialId, name: sourceName, page: 2, snippet: '答案出处' };
  const first = await save('annotation-4', [question('9'), question('2', { answer: 'A', answerSource: 'manual' })]);
  const second = await save('annotation-5', [question('5'), question('2', { explanation: '甲符合要求。', answerRefs: [ref] })]);
  const response = await merge([second.id, first.id]);
  expect(response.status).toBe(200);
  const { collection } = await response.json();
  expect(collection.questions.map((item: OriginalQuestion) => item.number)).toEqual(['2', '5', '9']);
  expect(collection.questions[0]).toMatchObject({ answer: 'A', explanation: '甲符合要求。', answerRefs: [ref] });
  expect((await (await merge([first.id, second.id])).json()).collection.id).toBe(collection.id);
  expect((await (await get(first.id)).json()).collection.questions[0].explanation).toBe('');
  expect((await (await get(second.id)).json()).collection.questions[0].answer).toBe('');
});

it('preserves independent AI solutions when merging and asks which conflicting AI answer to use',async()=>{
  const original=question('11',{answer:'A',answerSource:'original',explanation:'原文解析'});
  const ai=question('11',{answer:'B',answerSource:'ai',explanation:'独立的 AI 解析',explanationSource:'ai'});
  const first=await save('with-original-answer',[original]);
  const second=await save('with-only-ai-answer',[ai]);
  const {collection}=await (await merge([first.id,second.id])).json();
  expect(collection.questions[0]).toMatchObject({answer:'A',explanation:'原文解析',aiAlternative:{answer:'B',explanation:'独立的 AI 解析'}});
  const alternate=await save('with-another-ai-answer',[{...original,aiAlternative:{answer:'A',explanation:'另一份 AI 解析'}}]);
  const response=await (await merge([collection.id,alternate.id])).json();
  expect(response.conflicts).toHaveLength(1);
  const merged=await (await merge([collection.id,alternate.id],{[original.id]:alternate.id})).json();
  expect(merged.collection.questions[0]).toMatchObject({answer:'A',aiAlternative:{answer:'A',explanation:'另一份 AI 解析'}});
});

it('requires a choice for substantive conflicts and rejects documents outside the same source or destination', async () => {
  const disputed = question('4', { answer: 'A', answerSource: 'manual' });
  const first = await save('annotation-6', [disputed]);
  const second = await save('annotation-7', [{ ...disputed, answer: 'B' }]);
  const mistake = await save('annotation-6', [disputed], 'mistakes');
  const other = await save('annotation-8', [question('1', { materialId: 'other-source' })], 'knowledge', 'other-source');
  const response = await merge([second.id, first.id]);
  expect(await response.json()).toEqual({ conflicts: [{ questionId: disputed.id, versions: [{ collectionId: first.id, collectionName: first.name, question: disputed }, { collectionId: second.id, collectionName: second.name, question: { ...disputed, answer: 'B' } }] }] });
  expect((await (await merge([first.id, second.id], { [disputed.id]: second.id })).json()).collection.questions[0].answer).toBe('B');
  expect((await merge([first.id, second.id], { [disputed.id]: other.id })).status).toBe(400);
  expect((await merge([first.id, mistake.id])).status).toBe(400);
  expect((await merge([first.id, other.id])).status).toBe(400);
  expect((await merge([first.id, second.id], undefined, 'https://different.example')).status).toBe(400);
});

it('keeps an explanation tied to its compatible answer when the user chooses a conflict version', async () => {
  const a = question('2', { answer: 'A', answerSource: 'manual' });
  const b = { ...a, answer: 'B', explanation: '乙符合要求，所以选 B。' };
  const first = await save('explanation-for-a', [a]);
  const second = await save('explanation-for-b', [b]);
  const { collection } = await (await merge([first.id, second.id], { [a.id]: first.id })).json();
  expect(collection.questions[0]).toMatchObject({ answer: 'A', explanation: '' });
});

it('withholds protected and stale collections and rejects other courses', async () => {
  const first = await save('annotation-9', [question('6')]);
  const second = await save('annotation-10', [question('7')]);
  expect((await get(first.id, 'other')).status).toBe(400);
  expect((await get(first.id, courseId, 'mistakes')).status).toBe(400);
  await db.originalPracticeSession.create({ data: { id: 'exam', courseId, context: 'paper', content: JSON.stringify({ session: { mode: 'exam' }, questions: [question('6')] }) } });
  try {
    expect((await get(first.id)).status).toBe(400);
    expect((await merge([first.id, second.id])).status).toBe(400);
    expect((await (await get()).json()).collections).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: first.id })]));
  } finally { await db.originalPracticeSession.delete({ where: { id: 'exam' } }); }
  await db.material.update({ where: { id: sourceMaterialId }, data: { hash: 'changed' } });
  try { expect((await get(first.id)).status).toBe(400); }
  finally { await db.material.update({ where: { id: sourceMaterialId }, data: { hash: sourceMaterialId } }); }
});

it('uses original extraction order when printed question numbers are out of order', async () => {
  const source = await db.material.findUniqueOrThrow({ where: { id: 'other-source' } });
  const pages = [{ page: 1, text: '8、请选择正确答案。\nA. 甲\nB. 乙\n\n3、请选择正确答案。\nA. 甲\nB. 乙', method: 'docx-text', state: 'extracted', warnings: [] }];
  const [eighth, third] = parseOriginalQuestions(source, pages);
  expect([eighth?.number, third?.number]).toEqual(['8', '3']);
  await mkdir(path.join(dataDir, 'extractions'), { recursive: true });
  await writeFile(path.join(dataDir, 'extractions/other-source.json'), JSON.stringify({ state: 'complete', pageCount: 1, sourceCount: 1, durationMs: 1, updatedAt: 'test', pages }));
  const first = await save('printed-third', [third], 'knowledge', source.id);
  const second = await save('printed-eighth', [eighth], 'knowledge', source.id);
  const { collection } = await (await merge([first.id, second.id])).json();
  expect(collection?.questions.map((item: OriginalQuestion) => item.number)).toEqual(['8', '3']);
});

it('returns a single numbered document when identical merges arrive concurrently', async () => {
  const first = await save('parallel-first', [question('1')]);
  const second = await save('parallel-second', [question('2')]);
  const [left, right] = await Promise.all([merge([first.id, second.id]), merge([second.id, first.id])]);
  expect([left.status, right.status]).toEqual([200, 200]);
  const [a, b] = await Promise.all([left.json(), right.json()]);
  expect(a.collection).toMatchObject({ id: b.collection.id, ordinal: second.ordinal + 1 });
});

it('requires workspace authentication and isolates a guest database from owner collection IDs', async () => {
  const owner = await save('owner-isolated', [question('8')]);
  vi.stubEnv('PRIVATE_CLOUD', '1');
  vi.stubEnv('APP_URL', 'http://127.0.0.1:4175');
  vi.stubEnv('REMOTE_AUTH_URL', '');
  vi.stubEnv('BETTER_AUTH_SECRET', 'isolated-test-secret-only-for-practice-collections');
  const guest = createGuestSession();
  const headers = new Headers({ cookie: `${guestCookieName}=${guest.token}` });
  const workspace = await learningWorkspace(readGuestSession(headers)!);
  try {
    const url = `${api}?courseId=${courseId}&destination=knowledge`;
    expect((await GET(new Request(`${url}&id=${owner.id}`))).status).toBe(401);
    await workspace.db.course.create({ data: { id: courseId, name: '游客课程' } });
    expect((await GET(new Request(`${url}&id=${owner.id}`, { headers }))).status).toBe(400);
    expect(await (await GET(new Request(url, { headers }))).json()).toEqual({ collections: [] });
  } finally {
    await workspace.db.$disconnect();
    vi.unstubAllEnvs();
  }
});
