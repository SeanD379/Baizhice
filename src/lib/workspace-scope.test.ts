import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import type { LearningSession, WorkspaceContext } from './workspace-context';

const state = vi.hoisted(() => ({ session: null as LearningSession | null, enabled: true, directory: '' }));
vi.mock('./auth', () => ({ privateCloudEnabled: () => state.enabled }));
vi.mock('./private-access', () => ({ privateSession: async () => state.session, requirePrivateAccess: async () => null }));
vi.mock('./db', async () => {
  const { mkdtemp } = await import('node:fs/promises');
  state.directory = await mkdtemp(path.join(tmpdir(), 'lms-workspace-scope-'));
  const { workspaceContext } = await import('./workspace-context');
  const db = new Proxy({}, { get: (_, key) => Reflect.get(workspaceContext.getStore()!.db, key) });
  const schema = [
    'CREATE TABLE Course (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    'CREATE TABLE Material (id TEXT PRIMARY KEY, courseId TEXT NOT NULL, folderId TEXT, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, hash TEXT NOT NULL, filePath TEXT NOT NULL, fixture TEXT, chapter TEXT NOT NULL DEFAULT "未分类", status TEXT NOT NULL DEFAULT "stored", excluded BOOLEAN NOT NULL DEFAULT 0, conflictResolution TEXT, conflictFeedbackReason TEXT, conflictFeedbackNote TEXT, conflictResolvedAt DATETIME, origin TEXT NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(courseId, hash))',
    'CREATE TABLE Version (id TEXT PRIMARY KEY, courseId TEXT NOT NULL, number INTEGER NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, sourceIds TEXT NOT NULL, summary TEXT NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    'CREATE TABLE Folder (id TEXT PRIMARY KEY, courseId TEXT NOT NULL, name TEXT NOT NULL, parentId TEXT, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    'CREATE TABLE Conversation (id TEXT PRIMARY KEY, courseId TEXT NOT NULL)',
  ].map(sql => ({ type: 'table', name: sql.split(' ')[2], tbl_name: sql.split(' ')[2], sql }));
  return { db, getDataDir: () => workspaceContext.getStore()?.dataDir ?? state.directory, dataDir: state.directory, authDb: { $queryRawUnsafe: async () => schema } };
});
vi.mock('./material-auto-import', () => ({ queueMaterialImport: vi.fn() }));
import { GET as getFile } from '@/app/api/files/[id]/route';
import { GET as getWorkspace } from '@/app/api/workspace/route';
import { learningWorkspace, seedGuestWorkspace, withWorkspace } from './workspace-scope';
import { workspaceContext } from './workspace-context';

beforeEach(() => { state.enabled = true; state.session = null; vi.stubEnv('PRIVATE_OWNER_EMAIL', 'owner@example.invalid'); });
afterAll(async () => {
  const contexts = (globalThis as { learningWorkspaces?: Map<string, Promise<WorkspaceContext>> }).learningWorkspaces;
  if (contexts) for (const pending of contexts.values()) await (await pending).db.$disconnect();
  contexts?.clear();
  const directory = path.resolve(state.directory);
  if (!directory.startsWith(path.join(tmpdir(), 'lms-workspace-scope-'))) throw new Error('Unexpected test directory');
  await rm(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function session(kind: 'owner' | 'user' | 'guest'): LearningSession {
  return { user: { id: `test-${kind}`, email: `${kind}@example.invalid` }, ...(kind === 'guest' ? { guest: true, expiresAt: Date.now() + 60_000 } : {}) };
}
const identities = { owner: 'owner', user: 'user-f85ac825d102b9f2d546aa1679ea991ae845994c1343730d564f3fcd0a2168c3', guest: 'guest-f694ea3bb9e0f87197093b9fbce5cfd1a3beafef103b29d07cc3d10deb41eb46' };

it.each(['user', 'guest'] as const)('rejects old headerless %s writes before executing the learning handler', async kind => {
  state.session = session(kind);
  for (const header of [undefined, '']) {
    let writes = 0;
    const handler = withWorkspace(async () => { writes++; return new Response('saved'); });
    const response = await handler(new Request('https://example.invalid/api/notebook-assets', { method: 'POST', headers: header === undefined ? {} : { 'X-LMS-Workspace': header } }));
    expect(response.status).toBe(409); expect(response.headers.get('X-LMS-Workspace-Changed')).toBe('1'); expect(writes).toBe(0);
  }
});
it.each(['owner', 'user', 'guest'] as const)('allows a matching %s identity and rejects a mismatched identity', async kind => {
  state.session = session(kind);
  let writes = 0;
  const handler = withWorkspace(async () => { writes++; return Response.json({ kind: workspaceContext.getStore()?.kind }); });
  const matching = await handler(new Request('https://example.invalid/api/workspace', { method: 'POST', headers: { 'X-LMS-Workspace': identities[kind] } }));
  expect(matching.status).toBe(200); expect(await matching.json()).toEqual({ kind }); expect(writes).toBe(1);
  const wrong = await handler(new Request('https://example.invalid/api/workspace', { method: 'POST', headers: { 'X-LMS-Workspace': 'another-account' } }));
  expect(wrong.status).toBe(409); expect(writes).toBe(1);
});
it('preserves headerless legacy owner writes', async () => {
  state.session = session('owner');
  const handler = withWorkspace(async () => Response.json({ kind: workspaceContext.getStore()?.kind }));
  const response = await handler(new Request('https://example.invalid/api/workspace', { method: 'POST' }));
  expect(response.status).toBe(200); expect(await response.json()).toEqual({ kind: 'owner' });
});
it.each(['GET', 'HEAD'])('preserves headerless %s reads for ordinary browser file requests', async method => {
  state.session = session('user');
  expect((await withWorkspace(async () => new Response(null))(new Request('https://example.invalid/api/files/example', { method }))).status).toBe(200);
});
it('denies unauthenticated learning requests', async () => {
  expect((await withWorkspace(async () => new Response('must not run'))(new Request('https://example.invalid/api/workspace', { method: 'POST' }))).status).toBe(401);
});
it('preserves the local unauthenticated development workspace', async () => {
  state.enabled = false;
  expect((await withWorkspace(async () => new Response('local'))(new Request('https://example.invalid/api/workspace', { method: 'POST' }))).status).toBe(200);
});


const demoName = '初中英语知识点选择题训练.docx';

it('initializes a fresh guest with a readable copy of the English exercise document', async () => {
  const guest = { ...session('guest'), user: { id: 'fresh-test-guest', email: 'fresh@example.invalid' } };
  await seedGuestWorkspace(guest);
  const { db } = await learningWorkspace(guest);
  expect(await db.course.findMany({ select: { id: true, name: true } })).toEqual([{ id: 'high-school-chinese', name: '测试课程' }]);
  const materials = await db.material.findMany();
  expect(materials).toMatchObject([{ name: demoName, courseId: 'high-school-chinese', origin: '游客演示资料' }]);
  state.session = guest;
  const file = await getFile(new Request('https://example.invalid/api/files/demo'), { params: Promise.resolve({ id: materials[0].id }) });
  expect(file.status).toBe(200);
  expect(Buffer.from(await file.arrayBuffer())).toEqual(await readFile(path.join(process.cwd(), 'assets', 'samples', demoName)));
});

it('shows only the test course and custom courses for an existing guest without removing old data', async () => {
  state.session = { ...session('guest'), user: { id: 'old-test-guest', email: 'old@example.invalid' } };
  const { db } = await learningWorkspace(state.session);
  await db.course.createMany({ data: [
    { id: 'probability', name: '概率论 · 游客体验' },
    { id: 'high-school-chinese', name: '高中语文 · 学习之道' },
    { id: 'user-course', name: '自建课程' },
  ] });
  await db.material.create({ data: { courseId: 'probability', name: '旧演示资料', mime: 'application/pdf', size: 1, hash: 'old', filePath: 'old.pdf', origin: '旧示例' } });
  const response = await getWorkspace(new Request('https://example.invalid/api/workspace'));
  expect(response.status).toBe(200);
  const workspace = await response.json();
  expect(workspace.materials).toMatchObject([{ name: demoName, courseId: 'high-school-chinese' }]);
  expect(workspace.courses.map(({ name }: { name: string }) => name).sort()).toEqual(['测试课程', '自建课程'].sort());
  expect(await db.material.count({ where: { courseId: 'probability' } })).toBe(1);
  await Promise.all([getWorkspace(new Request('https://example.invalid/api/workspace')), getWorkspace(new Request('https://example.invalid/api/workspace'))]);
  expect(await db.material.count({ where: { courseId: 'high-school-chinese' } })).toBe(1);
  await db.material.deleteMany({ where: { courseId: 'high-school-chinese' } });
  const refreshed = await getWorkspace(new Request('https://example.invalid/api/workspace'));
  expect((await refreshed.json()).materials).toEqual([]);
});
