import { z } from 'zod';
import { extractionSchema, type Extraction } from './extraction-types';

const parseUrl = 'https://free-oxr.somark.cn/api/v1/parse/sync';
const formats = new Map([['application/pdf', 'pdf'], ['image/png', 'png'], ['image/jpeg', 'jpg']]);
const maxFileBytes = 20 * 1024 * 1024;
const maxPages = 20;
const blockSchema = z.object({
  idx: z.number().int(), type: z.string(), format: z.string(), content: z.string(),
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});
const responseSchema = z.object({
  code: z.literal(0),
  data: z.object({
    error: z.null().optional(),
    metadata: z.object({ page_num: z.number().int().positive() }),
    result: z.object({ outputs: z.object({ json: z.object({ pages: z.array(z.object({
      page_num: z.number().int().nonnegative(),
      page_size: z.object({ w: z.number().positive(), h: z.number().positive() }),
      blocks: z.array(blockSchema),
    })).max(maxPages) }) }) }),
  }),
});

export function oxrAvailable(mime: string) {
  return process.env.LMS_OXR_ENABLED === '1' && formats.has(mime);
}

export async function extractWithOXR({ mime }: { mime: string }, bytes: Uint8Array): Promise<Extraction> {
  const started = Date.now();
  const extension = formats.get(mime);
  if (!extension) throw new Error('OXR 支持 PDF、PNG 和 JPG。');
  if (bytes.length > maxFileBytes) throw new Error('OXR 试用支持 20 MB 以内的文件，请拆分后重试。');

  let sourceCount = 1;
  if (extension === 'pdf') {
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
    try { sourceCount = (await task.promise).numPages; }
    catch { throw new Error('无法读取 PDF 的原始页数，请确认文件未加密且可打开。'); }
    finally { await task.destroy(); }
  }
  if (sourceCount > maxPages) throw new Error('OXR 试用最多处理 20 页，请拆分 PDF 后重试。');

  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: mime }), `document.${extension}`);
  form.set('api_key', 'dummy');
  form.set('output_formats', 'json');
  form.set('element_formats', JSON.stringify({ table: 'markdown' }));
  let output: unknown;
  try {
    const response = await fetch(parseUrl, { method: 'POST', body: form, redirect: 'error', signal: AbortSignal.timeout(95_000) });
    if (!response.ok) throw new Error('Unexpected HTTP status');
    output = await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') throw new Error('OXR 等待超时。可以重试或使用本机识别。');
    throw new Error('OXR 服务暂不可用。可以重试或使用本机识别。');
  }

  const decoded = responseSchema.safeParse(output);
  if (!decoded.success) throw new Error('OXR 未返回可用的识别结果。可以重试或使用本机识别。');
  const returned = decoded.data.data;
  const sourcePages = returned.result.outputs.json.pages.sort((a, b) => a.page_num - b.page_num);
  if (returned.metadata.page_num !== sourceCount || sourcePages.length !== sourceCount || sourcePages.some((page, index) => page.page_num !== index)) {
    throw new Error('OXR 返回的页码与原文件不匹配，已保留原来的识别结果。');
  }

  const pages = sourcePages.map(page => {
    const number = page.page_num + 1;
    const lines: NonNullable<Extraction['pages'][number]['layout']>['lines'] = [];
    const blocks: NonNullable<Extraction['pages'][number]['blocks']> = [];
    for (const block of page.blocks.sort((a, b) => a.idx - b.idx)) {
      const [x, y, right, bottom] = block.bbox;
      const bbox = { x, y, width: right - x, height: bottom - y };
      if (bbox.width < 0 || bbox.height < 0) throw new Error('OXR 返回的版面坐标无效，已保留原来的识别结果。');
      const source = { sourceStart: number, sourceEnd: number, bbox };
      if (block.type === 'Picture' || block.format === 'url' || block.format === 'image' || block.format === 'base64') {
        blocks.push({ ...source, type: 'graphic', marker: '[图形：请对照原文]' });
        continue;
      }
      const content = block.content.trim();
      if (!content) continue;
      const math = block.format === 'latex';
      const text = math && !content.startsWith('$') ? `$$${content}$$` : content;
      lines.push({ text, bbox });
      if (math || block.type === 'Table') blocks.push({ ...source, type: math ? 'math' : 'table', text });
    }
    const text = lines.map(line => line.text).join('\n');
    const warnings = ['OXR 识别结果未经人工核对，题目、公式和表格请对照原文。'];
    if (blocks.some(block => block.type === 'graphic')) warnings.push('图形请查看原文件。');
    if (!text) warnings.push('此页没有识别出文字，请查看原文件。');
    return {
      page: number, text, method: 'oxr', state: text ? 'extracted' : 'empty', warnings, blocks,
      source: { kind: extension === 'pdf' ? 'page' : 'image', index: number },
      layout: { width: page.page_size.w, height: page.page_size.h, coordinateSystem: 'image-top-left', lines },
    };
  });
  if (!pages.some(page => page.text)) throw new Error('OXR 没有识别到可用文字，已保留原来的识别结果。');
  const result = extractionSchema.safeParse({
    state: pages.some(page => !page.text || page.blocks.some(block => block.type === 'graphic')) ? 'partial' : 'complete',
    pageCount: pages.length, sourceCount, pages, durationMs: Date.now() - started, updatedAt: new Date().toISOString(),
  });
  if (!result.success || Buffer.byteLength(JSON.stringify(result.data)) > 1_800_000) {
    throw new Error('OXR 识别结果超出存储限制，请拆分文件后重试。');
  }
  return result.data;
}
