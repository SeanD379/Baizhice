import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ extract: vi.fn(), find: vi.fn(), read: vi.fn(), running: vi.fn(), available: vi.fn() }));
vi.mock('@/lib/workspace-scope', () => ({ withWorkspace: (handler: unknown) => handler }));
vi.mock('@/lib/private-access', () => ({ requirePrivateAccess: async () => null }));
vi.mock('@/lib/db', () => ({ db: { material: { findUnique: mocks.find } } }));
vi.mock('@/lib/extraction', () => ({ extractMaterial: mocks.extract, readExtraction: mocks.read, isExtracting: mocks.running }));
vi.mock('@/lib/oxr-extraction', () => ({ oxrAvailable: mocks.available }));

import { GET, POST } from './route';

const material = { id: 'scan', filePath: 'file.pdf', fixture: null, mime: 'application/pdf', size: 100 };
const url = 'http://localhost/api/materials/scan/extraction';
const params = { params: Promise.resolve({ id: 'scan' }) };
const post = (body?: object) => POST(new Request(url, { method: 'POST', body: body && JSON.stringify(body) }), params);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.find.mockResolvedValue(material);
  mocks.extract.mockResolvedValue({ pages: [] });
  mocks.read.mockResolvedValue(null);
  mocks.running.mockReturnValue(false);
  mocks.available.mockReturnValue(true);
});

it('keeps a regular extraction local and advertises the optional cloud action', async () => {
  expect(await (await GET(new Request(url), params)).json()).toMatchObject({ oxrAvailable: true });
  expect((await post()).ok).toBe(true);
  expect(mocks.extract).toHaveBeenCalledWith(material, { continue: false, reuse: false });
});

it('only reuses existing extraction when requested', async () => {
  expect((await post({ reuse: true })).ok).toBe(true);
  expect(mocks.extract).toHaveBeenCalledWith(material, { continue: false, reuse: true });
});

it('requires consent and an enabled provider before running cloud extraction', async () => {
  expect((await post({ provider: 'oxr' })).status).toBe(400);
  mocks.available.mockReturnValue(false);
  expect((await post({ provider: 'oxr', confirmed: true })).status).toBe(400);
  expect(mocks.extract).not.toHaveBeenCalled();

  mocks.available.mockReturnValue(true);
  expect((await post({ provider: 'oxr', confirmed: true, continue: true })).status).toBe(400);
  expect(mocks.extract).not.toHaveBeenCalled();
  expect((await post({ provider: 'oxr', confirmed: true })).ok).toBe(true);
  expect(mocks.extract).toHaveBeenCalledWith(material, { provider: 'oxr' });
});
