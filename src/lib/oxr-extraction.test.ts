import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { extractWithOXR } from './oxr-extraction';
import { parseOriginalQuestions } from './question-bank';

const image = { mime: 'image/png' };
const textBlock = (idx: number, content: string) => ({ idx, type: 'Text', format: 'text', content, bbox: [10, 20, 100, 50] });
const page = (page_num: number, blocks = [textBlock(0, '识别内容')]) => ({ page_num, page_size: { w: 400, h: 600 }, blocks });
const response = (...pages: ReturnType<typeof page>[]) => Response.json({
  code: 0,
  data: { error: null, metadata: { page_num: pages.length }, result: { outputs: { json: { pages } } } },
});

afterEach(() => vi.unstubAllGlobals());

it('maps free API blocks to the source page and the existing question parser', async () => {
  const fetcher = vi.fn(async (_url: string, _init: RequestInit) => response(page(0, [
    textBlock(1, 'A. 甲\nB. 乙'),
    textBlock(0, '1. Which option is correct?'),
    { ...textBlock(2, 'x^2=4'), type: 'Formula', format: 'latex' },
    { ...textBlock(3, '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |'), type: 'Table', format: 'markdown' },
  ])));
  vi.stubGlobal('fetch', fetcher);

  const result = await extractWithOXR(image, Uint8Array.of(1, 2));
  const form = fetcher.mock.calls[0][1].body as FormData;
  expect(fetcher.mock.calls[0][0]).toBe('https://free-oxr.somark.cn/api/v1/parse/sync');
  expect(form.get('output_formats')).toBe('json');
  expect(form.get('file')).toMatchObject({ name: 'document.png', type: 'image/png' });
  expect(result).toMatchObject({ state: 'complete', sourceCount: 1, pages: [{
    page: 1, method: 'oxr', source: { kind: 'image', index: 1 },
    layout: { width: 400, height: 600, coordinateSystem: 'image-top-left', lines: [
      { text: '1. Which option is correct?', bbox: { x: 10, y: 20, width: 90, height: 30 } },
      expect.anything(), expect.anything(), expect.anything(),
    ] },
    blocks: expect.arrayContaining([
      expect.objectContaining({ type: 'math', text: '$$x^2=4$$' }),
      expect.objectContaining({ type: 'table', text: expect.stringContaining('| 1 | 2 |') }),
    ]),
  }] });
  const questions = parseOriginalQuestions({ id: 'scan', name: 'scan.png', mime: image.mime }, result.pages);
  expect(questions[0]).toMatchObject({ number: '1', sources: [{ page: 1 }] });
  expect(questions[0].options.map(option => option.label)).toEqual(['A', 'B']);
});

it('refuses a cloud result with missing or shifted source pages', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => response(page(1))));
  await expect(extractWithOXR(image, Uint8Array.of(1))).rejects.toThrow('页码');
});

it('checks the PDF page count against the original document', async () => {
  const bytes = await readFile('assets/samples/conditional.pdf');
  vi.stubGlobal('fetch', vi.fn(async () => response(page(0), page(1), page(2))));
  await expect(extractWithOXR({ mime: 'application/pdf' }, bytes)).rejects.toThrow('页码');
});

it('rejects HTTP-200 application errors and blank cloud output', async () => {
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({ code: 1133, message: 'parameter error', data: null }))
    .mockResolvedValueOnce(response(page(0, [])));
  vi.stubGlobal('fetch', fetcher);
  await expect(extractWithOXR(image, Uint8Array.of(1))).rejects.toThrow('OXR');
  await expect(extractWithOXR(image, Uint8Array.of(1))).rejects.toThrow('可用文字');
});
