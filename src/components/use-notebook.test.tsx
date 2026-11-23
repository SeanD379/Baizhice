// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { useNotebookStore, type NotebookStore } from './use-notebook';

const notebook = { courseId: 'chinese', revision: 1, updatedAt: '', document: { chapters: [], pages: [], inbox: [], trash: [] } };
const htmlFailure = () => new Response('<!DOCTYPE html><title>Server error</title>', { status: 500, headers: { 'Content-Type': 'text/html' } });

afterEach(() => vi.unstubAllGlobals());

it('shows a readable error for an HTML response and restores the notebook on retry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(htmlFailure())
    .mockResolvedValueOnce(htmlFailure())
    .mockResolvedValue(Response.json(notebook)));
  const root = createRoot(document.createElement('div'));
  let store!: NotebookStore;
  function TestNotebook() {
    store = useNotebookStore('chinese', true);
    return null;
  }

  try {
    await act(async () => root.render(<TestNotebook/>));
    expect(store.status).toBe('笔记暂不可用');
    expect(store.error).toBe('暂时无法读取笔记，请重试。');
    await act(async () => await expect(store.reload()).rejects.toThrow('暂时无法读取笔记，请重试。'));
    expect(store.error).toBe('暂时无法读取笔记，请重试。');
    await act(async () => store.reload());
    expect(store.error).toBe('');
    expect(store.data).toEqual(notebook);
  } finally {
    await act(async () => root.unmount());
  }
});
