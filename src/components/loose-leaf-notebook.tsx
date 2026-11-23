'use client';
import { workspaceFetch, workspaceLocalStorage } from '@/lib/workspace-storage';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Check, ChevronLeft, ChevronRight, Download, FilePlus2, GripVertical, History, Inbox, List, MoreHorizontal, PanelLeft, PencilLine, Plus, RotateCcw, Search, Settings2, FileText, Trash2, X } from 'lucide-react';
import { appendDocument, emptyDocument, equalContent, exportNotebookMarkdown, formatGeneratedNotebook, markChangedSources, richMarkdown, richText, searchNotebook, sourceBlocks, type KnowledgePage, type NotebookChapter, type NotebookHistory, type NotebookOrigin, type RichNode } from '@/lib/notebook';
import { buildLeafSheets, buildNotebookOutline, notebookRowsPerSheet, notebookTextColumns, readingPieces, type NotebookOutlineHeading } from '@/lib/notebook-pages';
import { canMoveDirectoryItem, maxNotebookGroupDepth, moveDirectoryItem, notebookDirectoryGroups, notebookGroupDepth, orderedNotebookPages, removeNotebookGroups, type DirectoryDrop, type DirectoryItem } from '@/lib/notebook-directory';
import type { Reference } from '@/lib/types';
import { NotebookContent, SourceNote } from './notebook-content';
import { NotebookEditor } from './notebook-editor';
import type { NotebookStore } from './use-notebook';
import { Button } from './ui/button';
import { Modal } from './ui/modal';

const paperChoices = [['blank', '空白'], ['ruled', '横线'], ['grid', '方格']] as const;
type Dialog = 'new-page' | 'new-group' | 'chapters' | 'manage-page' | 'confirm-trash-page' | 'inbox' | 'trash' | 'history' | null;
export function LooseLeafNotebook({ store, courseName, onGenerate, onReference, onLegacyVersions, onConfirmSource, initialPageId, initialInbox = false }: { store: NotebookStore; courseName: string; onGenerate: () => void; onReference: (reference: Reference) => void; onLegacyVersions: () => void; onConfirmSource: (origin: NotebookOrigin, body: string) => Promise<void>; initialPageId?: string; initialInbox?: boolean }) {
  const [active, setActive] = useState(''), [editing, setEditing] = useState<string | null>(null), [toc, setToc] = useState(false), [pinned, setPinned] = useState(false), [query, setQuery] = useState(''), [font, setFont] = useState('standard'), [settings, setSettings] = useState(false), [more, setMore] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(initialInbox ? 'inbox' : null), [title, setTitle] = useState(''), [chapter, setChapter] = useState(''), [inboxTarget, setInboxTarget] = useState('new'), [history, setHistory] = useState<NotebookHistory[]>([]), [dialogError, setDialogError] = useState(''), [uploading, setUploading] = useState(false), [width, setWidth] = useState(800), [heights, setHeights] = useState<Record<string, number>>({});
  const editHistory = useRef<HTMLDivElement>(null);
  const settingsId = useId();
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const reader = useRef<HTMLDivElement>(null), layout = useRef<HTMLDivElement>(null), measurement = useRef<HTMLDivElement>(null), restored = useRef(false);
  const [layoutWidth, setLayoutWidth] = useState(0);
  const [paperGeometry, setPaperGeometry] = useState({ key: '', width: 0 });
  const [focusPiece, setFocusPiece] = useState<{ pageId: string; index: number; headingIndex?: number; outlineId?: string } | null>(null);
  const [collapsedHeadings, setCollapsedHeadings] = useState<Set<string>>(() => new Set());
  const [chapterNames, setChapterNames] = useState<Record<string, string>>({});
  const [selectedGroups, setSelectedGroups] = useState<Set<string>>(() => new Set());
  const [managedPageId, setManagedPageId] = useState<string | null>(null);
  const [newGroupParent, setNewGroupParent] = useState<string | null>(null);
  const [groupEdit, setGroupEdit] = useState<{ id: string; title: string } | null>(null);
  const [draggedItem, setDraggedItem] = useState<DirectoryItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DirectoryDrop | null>(null);
  const document = store.data?.document;
  const compact = width < 760, step = compact ? 1 : 2, geometryKey = `${width}:${font}`;
  const paperSize = Math.min((width - (compact ? 0 : 18)) / step, 210 * 96 / 25.4);
  const paperWidth = Math.max(1, paperGeometry.key === geometryKey ? paperGeometry.width : paperSize - (width <= 700 ? 50 : 66));
  const textLineHeight = font === 'small' ? 22 : font === 'large' ? 30 : 26;
  const lineHeight = document?.paperType === 'ruled' ? textLineHeight + 12 : textLineHeight;
  const paperHeight = notebookRowsPerSheet * lineHeight;
  const textColumns = notebookTextColumns(paperWidth, textLineHeight);
  const orderedDocument = useMemo(() => document && { ...document, pages: orderedNotebookPages(document) }, [document]);
  const sheets = useMemo(() => orderedDocument ? buildLeafSheets(orderedDocument, paperWidth, heights, paperHeight, { lineHeight, columns: textColumns }) : [], [orderedDocument, paperWidth, heights, paperHeight, lineHeight, textColumns]);
  const headingOutline = useMemo(() => buildNotebookOutline(sheets), [sheets]);
  const initialPageRestored = useRef(false);
  useEffect(() => { if (initialPageId && !initialPageRestored.current) { const target = sheets.find(sheet => sheet.page.id === initialPageId); if (target) { setActive(target.id); initialPageRestored.current = true; } } }, [initialPageId, sheets]);
  const found = sheets.findIndex(sheet => sheet.id === active);
  const anchor = Number(active.slice(active.lastIndexOf(':') + 1));
  const fallback = sheets.findIndex(sheet => active.startsWith(`${sheet.page.id}:`) && sheet.pieces.some(piece => piece.index === anchor));
  const index = Math.max(0, found < 0 ? fallback < 0 ? sheets.findIndex(sheet => active.startsWith(`${sheet.page.id}:`)) : fallback : found), start = compact ? index : Math.floor(index / 2) * 2;
  const visible = sheets.slice(start, start + step), currentPage = sheets[index]?.page ?? document?.pages[0], editingPage = document?.pages.find(page => page.id === editing);
  const managedPage = document?.pages.find(page => page.id === managedPageId);
  const managedGroupPages = managedPage ? document?.pages.filter(page => page.chapterId === managedPage.chapterId) ?? [] : [];
  const managedPosition = managedGroupPages.findIndex(page => page.id === managedPageId);
  const visibleKey = visible.map(sheet => sheet.id).join('|');
  useEffect(() => {
    if (editing || focusPiece?.headingIndex === undefined || !reader.current) return;
    const body = [...reader.current.querySelectorAll<HTMLElement>('.loose-paper-body')].find(element => element.dataset.pageId === focusPiece.pageId && element.querySelector(`[data-piece-index="${focusPiece.index}"]`));
    const heading = body?.querySelector(`[data-piece-index="${focusPiece.index}"]`)?.querySelectorAll<HTMLElement>('[data-heading-level]')[focusPiece.headingIndex];
    heading?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [editing, focusPiece, visibleKey]);
  const results = useMemo(() => document ? searchNotebook(document, query) : [], [document, query]);
  useEffect(() => { store.setEditingActive(!!editing); return () => store.setEditingActive(false); }, [editing, store.setEditingActive]);
  useEffect(() => {
    const element = layout.current; if (!element) return;
    const update = () => setLayoutWidth(element.clientWidth); update();
    const observer = new ResizeObserver(update); observer.observe(element); return () => observer.disconnect();
  }, [!!document]);
  useEffect(() => {
    const element = reader.current; if (!element) return;
    const update = () => setWidth(element.clientWidth); update();
    const observer = new ResizeObserver(update); observer.observe(element); return () => observer.disconnect();
  }, [!!document, pinned]);
  useEffect(() => {
    const body = reader.current?.querySelector<HTMLElement>('.loose-paper-body'); if (!body) return;
    const measure = () => {
      const contentWidth = body.clientWidth;
      if (contentWidth > 0) setPaperGeometry(previous => previous.key === geometryKey && previous.width === contentWidth ? previous : { key: geometryKey, width: contentWidth });
    };
    measure(); const observer = new ResizeObserver(measure); observer.observe(body); return () => observer.disconnect();
  }, [geometryKey, visibleKey, document, editing]);
  useEffect(() => {
    try { const preferences = JSON.parse(workspaceLocalStorage.getItem('lms.notebook.preferences') ?? '{}'); setPinned(preferences.pinned === true); setFont(['small', 'standard', 'large'].includes(preferences.font) ? preferences.font : 'standard'); } catch { /* Optional reading preferences. */ }
  }, []);
  useEffect(() => { try { workspaceLocalStorage.setItem('lms.notebook.preferences', JSON.stringify({ pinned, font })); } catch { /* Reading works without storage. */ } }, [pinned, font]);
  useEffect(() => {
    if (initialPageId || !store.data || restored.current) return;
    restored.current = true;
    try { setActive(workspaceLocalStorage.getItem(`lms.notebook.position.${store.data.courseId}`) ?? ''); } catch { /* Default to the first knowledge point. */ }
  }, [initialPageId, store.data]);
  useEffect(() => { if (store.data && active) try { workspaceLocalStorage.setItem(`lms.notebook.position.${store.data.courseId}`, active); } catch { /* Optional reading position. */ } }, [active, store.data]);
  useEffect(() => {
    const element = measurement.current; if (!element) return;
    const measure = () => {
      const values: Record<string, number> = {};
      element.querySelectorAll<HTMLElement>('[data-measure-key]').forEach(block => { values[block.dataset.measureKey!] = Math.ceil(block.getBoundingClientRect().height); });
      setHeights(previous => JSON.stringify(previous) === JSON.stringify(values) ? previous : values);
    };
    measure(); const observer = new ResizeObserver(measure); observer.observe(element); element.querySelectorAll('[data-measure-key]').forEach(block => observer.observe(block)); return () => observer.disconnect();
  }, [document, paperWidth, font, textColumns]);
  function jump(pageId: string, search = '', heading?: NotebookOutlineHeading) {
    if (editing) { setEditing(null); void store.flush('切换知识点前保存'); }
    if (heading) {
      setFocusPiece({ pageId, index: heading.pieceIndex, headingIndex: heading.headingIndex, outlineId: heading.id });
      setActive(`${pageId}:${heading.pieceIndex}`);
      setToc(false);
      setQuery('');
      return;
    }
    const page = document?.pages.find(page => page.id === pageId), pieces = page ? readingPieces(page, textColumns) : [];
    const position = pieces.map(piece => richText(piece.node)).join('').toLocaleLowerCase().indexOf(search.toLocaleLowerCase());
    let offset = 0;
    const hit = search && position >= 0 ? pieces.find(piece => { offset += richText(piece.node).length; return offset > position; }) : undefined;
    const target = sheets.find(sheet => sheet.page.id === pageId && (!hit || sheet.pieces.some(piece => piece.index === hit.index))) ?? sheets.find(sheet => sheet.page.id === pageId);
    setFocusPiece(hit ? { pageId, index: hit.index } : null);
    if (target) setActive(target.id); setToc(false); setQuery('');
  }
  function openDialog(next: Dialog) { if (next === 'chapters') { setChapterNames({}); setSelectedGroups(new Set()); } setDialogError(''); setTitle(next === 'manage-page' ? currentPage?.title ?? '' : ''); setChapter(next === 'new-page' || next === 'manage-page' ? currentPage?.chapterId ?? '' : ''); setDialog(next); }
  async function finishEdit() { if (uploading || !editingPage) return; setEditing(null); await store.flush(`完成编辑：${editingPage.title}`); }
  async function checkpoint(summary: string) { await store.flush(summary); }
  function createPage(group?: NotebookChapter) {
    const name = (group?.title ?? title).trim();
    if (!name) return;
    const groupId = group?.id ?? chapter;
    const current = store.getCurrent()?.document;
    if (groupId && !current?.chapters.some(item => item.id === groupId)) {
      setDialogError('这个分组已移除，请重新选择。');
      return;
    }
    if (uploading || (current && current.pages.length >= 2000)) {
      setDialogError(uploading ? '图片正在上传，请稍后再打开分组。' : '这门课的活页已达上限，请先整理已有活页。');
      return;
    }
    const existingPage = group && current?.pages.find(page => page.chapterId === groupId);
    if (existingPage) { jump(existingPage.id); return; }
    const id = crypto.randomUUID();
    store.update(document => {
      document.pages.push({ id, title: name, chapterId: groupId || null, doc: emptyDocument() });
      return document;
    });
    setActive(`${id}:0`);
    setEditing(group ? null : id);
    setDialog(null);
    setDialogError('');
    if (group) { setFocusPiece(null); setToc(false); setQuery(''); }
    void checkpoint('新增知识点');
  }
  function openNewGroup(parentId: string | null = null) {
    setNewGroupParent(parentId);
    openDialog('new-group');
  }
  function createGroup() {
    const name = title.trim();
    if (!name) return;
    const current = store.getCurrent()?.document;
    if (!current || notebookGroupDepth(new Map(current.chapters.map(group => [group.id, group])), newGroupParent) >= maxNotebookGroupDepth) {
      setDialogError('上级分组已变化，请重新选择。');
      return;
    }
    if (newGroupParent && uploading) {
      setDialogError('图片正在上传，请稍后再创建子分组。');
      return;
    }
    if (newGroupParent && current.pages.length >= 2000) {
      setDialogError('这门课的活页已达上限，请先整理已有活页。');
      return;
    }
    const groupId = crypto.randomUUID();
    const pageId = newGroupParent ? crypto.randomUUID() : null;
    store.update(document => {
      document.chapters.push({ id: groupId, title: name, parentId: newGroupParent });
      if (pageId) document.pages.push({ id: pageId, title: name, chapterId: groupId, doc: emptyDocument() });
      return document;
    });
    if (pageId) {
      setActive(`${pageId}:0`);
      setEditing(pageId);
    }
    setDialog(null);
    void checkpoint(pageId ? '新建子分组与活页' : '新建笔记分组');
  }
  function deleteGroups(ids: Set<string>) {
    store.update(document => { removeNotebookGroups(document, ids); return document; });
    setSelectedGroups(previous => new Set([...previous].filter(id => !ids.has(id))));
    void checkpoint('删除笔记分组');
  }
  function finishManagingGroups() {
    if (Object.keys(chapterNames).length) store.update(document => {
      document.chapters.forEach(chapter => {
        const name = chapterNames[chapter.id]?.trim();
        if (name) chapter.title = name;
      });
      return document;
    });
    setDialog(null);
    void checkpoint('管理笔记分组');
  }
  function finishGroupRename(id: string, title: string, original: string) {
    setGroupEdit(null);
    const name = title.trim();
    if (!name || name === original) return;
    store.update(document => {
      if (!id) document.ungrouped = { ...document.ungrouped, title: name };
      else {
        const group = document.chapters.find(group => group.id === id);
        if (group) group.title = name;
      }
      return document;
    });
    void checkpoint('重命名笔记分组');
  }
  function endDirectoryDrag() {
    setDraggedItem(null);
    setDropTarget(null);
  }
  function dragDirectoryItem(item: DirectoryItem) {
    return {
      draggable: true,
      onDragStart(event: DragEvent) {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-baizhice-note', item.id || 'ungrouped');
        setDraggedItem(item);
      },
      onDragEnd: endDirectoryDrag,
    };
  }
  function dropOnDirectoryItem(target: DirectoryItem) {
    function destination(event: DragEvent<HTMLElement>): DirectoryDrop {
      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = rect.height ? (event.clientY - rect.top) / rect.height : 0.5;
      const position = target.kind === 'page' ? (draggedItem?.kind === 'heading' ? 'inside' : ratio < 0.5 ? 'before' : 'after')
        : target.kind === 'group' && draggedItem?.kind !== 'group' ? 'inside'
        : ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
      return { ...target, position };
    }
    return {
      'data-drop': dropTarget?.kind === target.kind && dropTarget.id === target.id ? dropTarget.position : undefined,
      onDragOver(event: DragEvent<HTMLElement>) {
        if (!document || !draggedItem) return;
        const drop = destination(event);
        if (!canMoveDirectoryItem(document, draggedItem, drop)) {
          setDropTarget(null);
          return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropTarget(previous => previous?.kind === drop.kind && previous.id === drop.id && previous.position === drop.position ? previous : drop);
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
        setDropTarget(previous => previous?.kind === target.kind && previous.id === target.id ? null : previous);
      },
      onDrop(event: DragEvent<HTMLElement>) {
        if (!document || !draggedItem) return;
        const drop = destination(event);
        endDirectoryDrag();
        if (!canMoveDirectoryItem(document, draggedItem, drop)) return;
        event.preventDefault();
        if (draggedItem.kind === 'heading') setEditing(null);
        store.update(document => { moveDirectoryItem(document, draggedItem, drop); return document; });
        void checkpoint('调整笔记目录');
      },
    };
  }
  function editDocument(next: RichNode) { if (!editingPage) return; store.update(document => { const page = document.pages.find(page => page.id === editingPage.id)!; page.doc = markChangedSources(page.doc, next); return document; }); }
  async function confirm(id: string, origin: NotebookOrigin) {
    try {
      const block = document?.pages.flatMap(page => sourceBlocks(page.doc)).find(block => block.attrs?.id === id);
      await onConfirmSource(origin, block ? richMarkdown(block) : '');
      store.update(document => {
        const visit = (node: RichNode): RichNode => ({ ...node, ...(node.type === 'sourceBlock' && node.attrs?.id === id ? { attrs: { ...node.attrs, origin: { ...origin, needsReview: false } } } : {}), ...(node.content ? { content: node.content.map(visit) } : {}) });
        document.pages.forEach(page => { page.doc = visit(page.doc); }); return document;
      }); await checkpoint('核对笔记来源');
    } catch (reason) { setDialogError(reason instanceof Error ? reason.message : '核对暂未保存'); }
  }
  function movePage(page: KnowledgePage, direction: number) { store.update(document => { const group = document.pages.filter(item => item.chapterId === page.chapterId), targetPage = group[group.findIndex(item => item.id === page.id) + direction]; if (targetPage) { const position = document.pages.findIndex(item => item.id === page.id), target = document.pages.findIndex(item => item.id === targetPage.id); [document.pages[position], document.pages[target]] = [document.pages[target], document.pages[position]]; } return document; }); void checkpoint('调整知识点顺序'); }
  function moveToTrash() {
    store.update(document => {
      const position = document.pages.findIndex(page => page.id === managedPageId);
      if (position >= 0) {
        const [page] = document.pages.splice(position, 1);
        document.trash.push({ ...page, deletedAt: new Date().toISOString() });
      }
      return document;
    });
    setEditing(null);
    setDialog(null);
    void checkpoint('将知识点移到回收区');
  }
  function exportNotebook() {
    if (!orderedDocument) return;
    const text = exportNotebookMarkdown(orderedDocument, courseName);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' })); const link = window.document.createElement('a'); link.href = url; link.download = `${courseName}-活页笔记.md`; link.click(); URL.revokeObjectURL(url);
  }
  function renderHeadingTree(pageId: string, entries: NotebookOutlineHeading[]) {
    if (!entries.length) return null;
    return <ul className="loose-toc-headings">{entries.map(entry => {
      const item = entry.docIndex === undefined ? undefined : { kind: 'heading' as const, id: entry.id, pageId, docIndex: entry.docIndex };
      const collapsed = collapsedHeadings.has(entry.id);
      const current = focusPiece?.outlineId === entry.id && entry.sheetIndex >= start && entry.sheetIndex < start + step;
      return <li key={entry.id}>
        <div className="loose-toc-heading" data-level={entry.level}>
          {entry.children.length ? <button type="button" className="loose-toc-toggle" aria-label={`${collapsed ? '展开' : '折叠'} ${entry.title}`} aria-expanded={!collapsed} onClick={() => setCollapsedHeadings(previous => {
            const next = new Set(previous);
            if (next.has(entry.id)) next.delete(entry.id);
            else next.add(entry.id);
            return next;
          })}><ChevronRight size={13}/></button> : <span className="loose-toc-toggle" aria-hidden="true"/>}
          <button className="loose-toc-jump" type="button" aria-current={current ? 'location' : undefined} onClick={() => jump(pageId, '', entry)}
            {...(item && !uploading ? { ...dragDirectoryItem(item), ...dropOnDirectoryItem(item) } : {})}>
            <span className="loose-toc-note-name">{item && <GripVertical size={13} aria-hidden="true"/>}<span>{entry.title}</span></span><small>{entry.sheetIndex + 1} 页</small>
          </button>
        </div>
        {!collapsed && renderHeadingTree(pageId, entry.children)}
      </li>;
    })}</ul>;
  }

  const groups = document ? notebookDirectoryGroups(document) : [];
  const chaptersById = new Map(groups.map(group => [group.id, group]));
  const firstPageByGroup = new Map<string, string>();
  for (const page of orderedDocument?.pages ?? []) {
    let id = page.chapterId ?? '';
    while (!firstPageByGroup.has(id)) {
      firstPageByGroup.set(id, page.id);
      const parentId = chaptersById.get(id)?.parentId;
      if (!parentId) break;
      id = parentId;
    }
  }
  const ungroupedTitle = document?.ungrouped?.title ?? '未分类';
  function chapterPath(group: NotebookChapter): string {
    const parent = group.parentId ? chaptersById.get(group.parentId) : undefined;
    return parent ? `${chapterPath(parent)} / ${group.title}` : group.title;
  }
  function renderGroup(group: NotebookChapter, level: number): ReactNode {
    const pages = document!.pages.filter(page => (page.chapterId ?? '') === group.id);
    const children = group.id ? groups.filter(child => child.parentId === group.id) : [];
    const firstPageId = firstPageByGroup.get(group.id);
    return <section key={group.id} data-group-id={group.id} data-group-level={level}>
      <div className="loose-chapter-heading" {...dropOnDirectoryItem({ kind: 'group', id: group.id })}>
        {groupEdit?.id === group.id
          ? <input aria-label="分组名称" value={groupEdit.title} autoFocus maxLength={80}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setGroupEdit({ id: group.id, title: event.target.value })}
              onBlur={() => finishGroupRename(group.id, groupEdit.title, group.title)}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Enter') finishGroupRename(group.id, groupEdit.title, group.title);
                if (event.key === 'Escape') setGroupEdit(null);
              }}/>
          : <button type="button" className="loose-group-name" aria-label={`打开分组：${group.title}`}
              aria-disabled={!firstPageId && !group.id}
              title={firstPageId ? '打开组内第一张活页' : group.id ? '打开分组的第一张空白活页' : '暂无未分类的活页'}
              onClick={() => {
                if (firstPageId) jump(firstPageId);
                else if (group.id) createPage(group);
              }}
              {...dragDirectoryItem({ kind: 'group', id: group.id })}>
              <GripVertical size={13} aria-hidden="true"/><b>{group.title}</b>
            </button>}
        <small>{pages.length}</small>
        {group.id && level < maxNotebookGroupDepth && <button type="button" className="loose-group-add"
          title="新建子分组" aria-label={`在${group.title}下新建子分组`} onClick={() => openNewGroup(group.id)}><Plus size={14}/></button>}
        <button type="button" className="loose-group-rename" title="修改分组名称"
          aria-label={`重命名分组：${group.title}`} disabled={groupEdit?.id === group.id}
          onClick={() => setGroupEdit({ id: group.id, title: group.title })}><PencilLine size={14}/></button>
      </div>
      {children.map(child => renderGroup(child, level + 1))}
      {pages.map(page => <div key={page.id} className="loose-toc-note">
        <button type="button" className="loose-toc-jump"
          aria-current={currentPage?.id === page.id && !(focusPiece?.outlineId && focusPiece.pageId === page.id) ? 'location' : undefined}
          onClick={() => jump(page.id)}
          {...dragDirectoryItem({ kind: 'page', id: page.id })}
          {...dropOnDirectoryItem({ kind: 'page', id: page.id })}>
          <span className="loose-toc-note-name"><GripVertical size={13} aria-hidden="true"/><span>{page.title}</span></span>
          <small>{sheets.findIndex(sheet => sheet.page.id === page.id) + 1} 页</small>
        </button>
        {renderHeadingTree(page.id, headingOutline.get(page.id) ?? [])}
      </div>)}
    </section>;
  }
  const canGroupNotes = !!document?.chapters.length;
  const tocContent = document && <nav className="loose-toc" aria-label="活页标题目录">
    <header><div><b>标题目录</b><small>{document.pages.length} 张活页笔记</small></div><Button size="icon" variant="ghost" disabled={layoutWidth < 760} aria-label={pinned ? '取消固定目录' : '固定目录'} onClick={() => { setPinned(!pinned); setToc(false); }}><PanelLeft size={16}/></Button></header>
    {(canGroupNotes || document.pages.length > 1) && <small className="loose-toc-drag-hint">拖动可排序或换组</small>}
    {groups.filter(group => !group.parentId).map(group => renderGroup(group, 1))}
    <div className="loose-toc-actions">
      <Button variant="ghost" onClick={() => openNewGroup()}><Plus size={14}/>新建分组</Button>
      <Button variant="ghost" disabled={!canGroupNotes} onClick={() => openDialog('chapters')}><Settings2 size={14}/>管理分组</Button>
    </div>
  </nav>;

  return <section className={`loose-notebook font-${font} paper-${document?.paperType ?? 'blank'}`} aria-label="我的活页笔记" style={{ '--paper-row-height': `${lineHeight}px`, '--paper-body-height': `${paperHeight}px` } as CSSProperties}>
    <header className="loose-heading"><h1>我的活页笔记</h1><div className="loose-heading-actions"><Button onClick={() => openDialog('new-page')} disabled={!document}><Plus size={16}/>新建知识点</Button><Button variant="primary" disabled={uploading} onClick={() => { setEditing(null); onGenerate(); }}><FileText size={16}/>从资料整理</Button></div></header>
    <div className="loose-toolbar"><div className="loose-reader-tools"><Button variant="ghost" onClick={() => setToc(!toc)} aria-expanded={toc}><List size={16}/>目录</Button><label className="loose-search"><Search size={15}/><input aria-label="搜索知识点" placeholder="搜索知识点或正文" value={query} onChange={event => setQuery(event.target.value)}/>{query && <button type="button" aria-label="清除搜索" onClick={() => setQuery('')}><X size={13}/></button>}</label></div><div className="loose-reader-tools">{document && <span className={`loose-save-status${['已保存', '已同步'].includes(store.status) ? ' sr-only' : ''}`} role="status">{store.status}</span>}<button type="button" className="loose-settings-trigger" aria-label="阅读设置" aria-expanded={settings} aria-controls={settings ? settingsId : undefined} onClick={() => setSettings(!settings)}><Settings2 size={16}/></button><div className="loose-more"
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMore(false); }}
      onKeyDown={event => {
        if (event.key === 'Escape' && more) { event.stopPropagation(); setMore(false); moreTrigger.current?.focus(); }
      }}>
      <button ref={moreTrigger} className="loose-more-trigger" type="button" aria-label="更多笔记操作" aria-expanded={more} onClick={() => setMore(!more)}><MoreHorizontal size={18}/></button>
      {more && <div className="loose-menu" role="group" aria-label="更多笔记操作">
        <button type="button" onClick={() => { setMore(false); openDialog('inbox'); }}>
          <Inbox size={17}/><span>待整理</span>{!!document?.inbox.length && <small>{document.inbox.length}</small>}
        </button>
        <button type="button" onClick={() => {
          setMore(false);
          openDialog('history');
          void workspaceFetch(`/api/notebooks/${store.data?.courseId}?history=1`).then(async response => {
            if (!response.ok) throw new Error();
            setHistory((await response.json()).snapshots ?? []);
          }).catch(() => setDialogError('版本记录暂时不可用'));
        }}><History size={17}/><span>版本记录</span></button>
        <div className="loose-menu-divider"/>
        <button type="button" disabled={!document?.pages.length} onClick={() => { setMore(false); exportNotebook(); }}>
          <Download size={17}/><span>导出笔记</span>
        </button>
        <button type="button" onClick={() => { setMore(false); openDialog('trash'); }}>
          <Trash2 size={17}/><span>回收区</span>{!!document?.trash.length && <small>{document.trash.length}</small>}
        </button>
      </div>}
    </div></div></div>
    {settings && <div className="loose-settings" id={settingsId} role="region" aria-label="阅读设置">
      <div className="loose-setting-group" role="group" aria-label="字号">
        <span className="loose-setting-label">字号</span>
        <div className="loose-setting-options">
          {[['small', '小'], ['standard', '标准'], ['large', '大']].map(([value, label]) => <button type="button" className="loose-setting-choice" key={value} aria-pressed={font === value} onClick={() => setFont(value)}>
            <span className="loose-font-preview" data-size={value} aria-hidden="true">字</span>
            <span>{label}</span>
            {font === value && <Check className="loose-setting-check" size={12} aria-hidden="true"/>}
          </button>)}
        </div>
      </div>
      <div className="loose-setting-group" role="group" aria-label="纸张">
        <span className="loose-setting-label">纸张</span>
        <div className="loose-setting-options">
          {paperChoices.map(([value, label]) => {
            const selected = (document?.paperType ?? 'blank') === value;
            return <button className="loose-setting-choice" type="button" key={value} disabled={!document} aria-label={label + '纸'} aria-pressed={selected} onClick={() => store.update(document => ({ ...document, paperType: value }))}>
              <span aria-hidden="true" className={`loose-paper-preview preview-${value}`}/>
              <span>{label}</span>
              {selected && <Check className="loose-setting-check" size={12} aria-hidden="true"/>}
            </button>;
          })}
        </div>
      </div>
      <div className="loose-setting-group" role="group" aria-label="目录">
        <span className="loose-setting-label">目录</span>
        <label className="loose-directory-control">
          <span className="loose-directory-icon" aria-hidden="true"><PanelLeft size={16}/></span>
          <span>固定目录{layoutWidth < 760 && <small>宽屏可用</small>}</span>
          <input className="sr-only" type="checkbox" role="switch" aria-label="固定目录" disabled={layoutWidth < 760} checked={pinned} onChange={event => setPinned(event.target.checked)}/>
          <span aria-hidden="true" className="loose-directory-switch"/>
        </label>
      </div>
    </div>}
    {store.error && <div className="loose-notice" role="alert">{store.error}<Button size="sm" onClick={() => void (store.data ? store.flush() : store.reload().catch(() => undefined))}>重试</Button></div>}{dialogError && !dialog && <p role="alert" className="modal-error">{dialogError}</p>}
    {store.conflict && <div className="loose-conflict" role="alert"><h3>另一台设备也修改了笔记</h3><p>本机草稿与云端内容都保留着。你可以把本机修改保留为独立活页，再逐页整理。</p><div className="loose-conflict-columns"><div><b>本机稿</b><small>纸张：{paperChoices.find(([value]) => value === (document?.paperType ?? 'blank'))?.[1]}</small>{document?.pages.filter(page => !store.conflict!.document.pages.some(other => equalContent(other, page))).map(page => <p key={page.id}>{page.title}<small>{richText(page.doc).slice(0, 100)}</small></p>)}</div><div><b>云端稿</b><small>纸张：{paperChoices.find(([value]) => value === (store.conflict!.document.paperType ?? 'blank'))?.[1]}</small>{store.conflict.document.pages.map(page => <p key={page.id}>{page.title}<small>{richText(page.doc).slice(0, 100)}</small></p>)}</div></div><Button variant="primary" onClick={() => { setEditing(null); store.resolveConflict(true); }}>保留两份，继续整理</Button><Button onClick={() => { setEditing(null); store.resolveConflict(false); }}>使用云端，本机稿移到回收区</Button></div>}
    {query && <div className="loose-search-results" aria-label="知识点搜索结果">{results.length ? results.map(result => <button type="button" key={result.page.id} onClick={() => jump(result.page.id, query)}><small>{result.chapter}</small><b>{result.page.title}</b><span>{result.snippet}</span></button>) : <p>没有找到相关知识点，试试其他关键词。</p>}</div>}
    {!document ? <div className="loose-loading" role="status">{store.status}</div> : <div ref={layout} className={`loose-layout ${pinned && layoutWidth >= 760 ? 'with-toc' : ''}`}>
      {pinned && layoutWidth >= 760 && <aside>{tocContent}</aside>}
      <div className="loose-reader" ref={reader}>
        {toc && <aside className="loose-toc-drawer"><Button size="icon" variant="ghost" aria-label="关闭目录" onClick={() => setToc(false)}><X size={16}/></Button>{tocContent}</aside>}
        {!document.pages.length ? <div className="loose-empty">
      <BookOpen size={30} aria-hidden="true"/>
      <h2>从第一张活页开始</h2>
      <Button variant="primary" onClick={() => openDialog('new-page')}><FilePlus2 size={16}/>写第一张活页</Button>
    </div> : editingPage ? <article className="loose-edit-page"><header><div><small>{document.chapters.find(chapter => chapter.id === editingPage.chapterId)?.title ?? ungroupedTitle} · 正在编辑</small><h2>{editingPage.title}</h2></div><div className="loose-edit-actions"><div className="notebook-history" ref={editHistory}/><Button disabled={uploading} variant="primary" onClick={() => void finishEdit()}><Check size={15}/>完成编辑</Button></div></header><NotebookEditor key={editingPage.id} document={formatGeneratedNotebook(editingPage.doc)} historyContainer={editHistory} onChange={editDocument} onUploadingChange={setUploading}/><p className="loose-editor-hint">每页最多 {notebookRowsPerSheet} 行，超出内容会在阅读时自动续页。图片支持粘贴或拖入。</p></article> : <>
          <div className={`loose-spread ${compact ? 'single' : ''}`} tabIndex={0} aria-label="双页知识点笔记，左右方向键翻页" onKeyDown={event => { if ((event.target as HTMLElement).closest('button,input,a')) return; if (event.key === 'ArrowRight' && start + step < sheets.length) { event.preventDefault(); setActive(sheets[start + step].id); } if (event.key === 'ArrowLeft' && start > 0) { event.preventDefault(); setActive(sheets[Math.max(0, start - step)].id); } }}>
            {visible.map((sheet, offset) => <article className="loose-paper" key={sheet.id} aria-label={`第 ${start + offset + 1} 页 · ${sheet.page.title}`}><header><small>{document.chapters.find(chapter => chapter.id === sheet.page.chapterId)?.title ?? ungroupedTitle}{sheet.continuation > 0 && ` · 续 ${sheet.continuation}`}</small><div><h2>{sheet.page.title}</h2><button type="button" aria-label={`管理知识点：${sheet.page.title}`} onClick={() => { setActive(sheet.id); setManagedPageId(sheet.page.id); setDialogError(''); setTitle(sheet.page.title); setChapter(sheet.page.chapterId ?? ''); setDialog('manage-page'); }}><MoreHorizontal size={16}/></button></div></header><div className="loose-paper-body notebook-rich" data-page-id={sheet.page.id} onDoubleClick={() => setEditing(sheet.page.id)}>{sheet.pieces.map(piece => <div className={`loose-reading-piece ${piece.generated ? 'notebook-generated-piece ' : ''}${focusPiece?.pageId === sheet.page.id && focusPiece.index === piece.index ? 'search-hit' : ''}`} key={piece.index} data-piece-index={piece.index}><div tabIndex={0} role="button" aria-label={`编辑正文：${sheet.page.title}`} onClick={event => { if (!(event.target as HTMLElement).closest('a,button')) { setActive(sheet.id); setEditing(sheet.page.id); } }} onKeyDown={event => { if (event.key === 'Enter' && event.target === event.currentTarget) setEditing(sheet.page.id); }}><NotebookContent node={piece.node}/></div>{piece.origin && <SourceNote origin={piece.origin} onReference={onReference} onConfirm={() => void confirm(piece.sourceId!, piece.origin!)}/>}</div>)}{!sheet.pieces.length && <button type="button" className="loose-blank-page" onClick={() => setEditing(sheet.page.id)}>点击写下自己的理解…</button>}</div><footer><button type="button" onClick={() => { setActive(sheet.id); setEditing(sheet.page.id); }}><PencilLine size={13}/>补充笔记</button><span>{start + offset + 1}</span></footer></article>)}
            {!compact && visible.length === 1 && <article className="loose-paper loose-end-paper"><BookOpen size={26}/><p>新的理解，留给下一张活页。</p><Button variant="ghost" onClick={() => openDialog('new-page')}><Plus size={15}/>插入活页</Button></article>}
          </div><footer className="loose-pager"><Button variant="ghost" disabled={start === 0} onClick={() => setActive(sheets[Math.max(0, start - step)].id)}><ChevronLeft size={16}/>上一页</Button><span aria-live="polite">第 {start + 1}{visible.length > 1 ? `–${start + visible.length}` : ''} 页 / 共 {sheets.length} 页</span><Button variant="ghost" disabled={start + step >= sheets.length} onClick={() => setActive(sheets[start + step].id)}>下一页<ChevronRight size={16}/></Button></footer>
        </>}
        <div className="loose-measure notebook-rich-input" ref={measurement} aria-hidden="true" style={{ width: paperWidth }}>{document.pages.flatMap(page => readingPieces(page, textColumns).map(piece => <div data-measure-key={`${page.id}:${piece.index}`} key={`${page.id}:${piece.index}`} className={piece.generated ? 'notebook-generated-piece' : undefined}><NotebookContent node={piece.node}/>{piece.origin && <SourceNote origin={piece.origin}/>}</div>))}</div>
      </div>
    </div>}
    <Modal open={dialog === 'new-page' || dialog === 'manage-page' || dialog === 'confirm-trash-page'}
      onOpenChange={open => { if (!open) setDialog(dialog === 'confirm-trash-page' ? 'manage-page' : null); }}
      title={dialog === 'new-page' ? '新建知识点' : dialog === 'confirm-trash-page' ? '移到回收区？' : '管理这张活页'}
      description={dialog === 'new-page' ? (chapter ? `在「${chaptersById.get(chapter)?.title ?? ungroupedTitle}」中创建活页。` : '创建后直接进入编辑。') : dialog === 'confirm-trash-page'
        ? `「${managedPage?.title ?? title}」将从目录移除，可在回收区恢复。`
        : '可以改名、换分组，或调整这张活页在组内的顺序。'} error={dialogError}>
      {dialog === 'confirm-trash-page' ? <div className="modal-footer">
        <Button autoFocus onClick={() => setDialog('manage-page')}>取消</Button>
        <Button variant="danger" disabled={!managedPage} onClick={moveToTrash}>确认移到回收区</Button>
      </div> : <>
        <label className="notebook-form-label">活页笔记名称<input autoFocus value={title} maxLength={120} onChange={event => setTitle(event.target.value)}/></label>
        {dialog === 'manage-page' && <label className="notebook-form-label">所属分组<select value={chapter} onChange={event => setChapter(event.target.value)}>
          <option value="">{ungroupedTitle}</option>{document?.chapters.map(chapter => <option value={chapter.id} key={chapter.id}>{chapterPath(chapter)}</option>)}
        </select></label>}
        {dialog === 'manage-page' && managedPage && <div className="loose-manage-actions">
          <Button disabled={managedPosition <= 0} onClick={() => movePage(managedPage, -1)}><ArrowUp size={15}/>上移</Button>
          <Button disabled={managedPosition >= managedGroupPages.length - 1} onClick={() => movePage(managedPage, 1)}><ArrowDown size={15}/>下移</Button>
          <Button className="loose-recycle-action" variant="danger" onClick={() => setDialog('confirm-trash-page')}><Trash2 size={15}/>移到回收区</Button>
        </div>}
        <div className="modal-footer">
          <Button onClick={() => setDialog(null)}>取消</Button>
          <Button variant="primary" disabled={!title.trim() || (dialog === 'manage-page' && !managedPage)} onClick={() => {
            if (dialog === 'new-page') { createPage(); return; }
            store.update(document => {
              const page = document.pages.find(page => page.id === managedPageId);
              if (page) { page.title = title.trim(); page.chapterId = chapter || null; }
              return document;
            });
            setDialog(null);
            void checkpoint('修改知识点名称与章节');
          }}>确认</Button>
        </div>
      </>}
    </Modal>
    <Modal open={dialog === 'new-group'} onOpenChange={open => { if (!open) setDialog(null); }} title={newGroupParent ? "新建子分组" : "新建笔记分组"} description={newGroupParent ? `归入「${chaptersById.get(newGroupParent)?.title ?? ""}」，并创建一张同名活页。` : "创建后，可以在目录里把活页拖进这个分组。"} error={dialogError}>
      <form onSubmit={event => { event.preventDefault(); createGroup(); }}>
        <label className="notebook-form-label">分组名称<input autoFocus value={title} onChange={event => setTitle(event.target.value)} placeholder="例如：现代文阅读" maxLength={80}/></label>
        <div className="modal-footer"><Button onClick={() => setDialog(null)}>取消</Button><Button type="submit" variant="primary" disabled={!title.trim()}>创建分组</Button></div>
      </form>
    </Modal>
    <Modal open={dialog === 'chapters'} onOpenChange={open => { if (!open) finishManagingGroups(); }} title="管理笔记分组" description={`移除分组后，直接归属的笔记会回到「${ungroupedTitle}」，子分组会移到上一级。`}>
      <div className="loose-chapter-manager">{document?.chapters.map(chapter => {
        const siblings = groups.filter(group => (group.parentId ?? null) === (chapter.parentId ?? null));
        const position = siblings.findIndex(group => group.id === chapter.id);
        const moveGroup = (direction: -1 | 1) => store.update(document => {
          const neighbor = siblings[position + direction];
          if (neighbor) moveDirectoryItem(document, { kind: 'group', id: chapter.id }, { kind: 'group', id: neighbor.id, position: direction < 0 ? 'before' : 'after' });
          return document;
        });
        return <div key={chapter.id}>
        <input className="loose-group-checkbox" type="checkbox" aria-label={`选择分组：${chapterPath(chapter)}`} checked={selectedGroups.has(chapter.id)} onChange={event => {
          const checked = event.target.checked;
          setSelectedGroups(previous => {
            const next = new Set(previous);
            if (checked) next.add(chapter.id); else next.delete(chapter.id);
            return next;
          });
        }}/>
        <input aria-label={`分组名称：${chapter.title}`} value={chapterNames[chapter.id] ?? chapter.title} maxLength={80} onChange={event => {
          const name = event.target.value;
          setChapterNames(previous => ({ ...previous, [chapter.id]: name }));
        }}/>
        <Button size="icon" aria-label={`上移分组：${chapter.title}`} disabled={!position} onClick={() => moveGroup(-1)}><ArrowUp size={14}/></Button>
        <Button size="icon" aria-label={`下移分组：${chapter.title}`} disabled={position === siblings.length - 1} onClick={() => moveGroup(1)}><ArrowDown size={14}/></Button>
        <Button size="icon" variant="ghost" aria-label={`移除分组：${chapter.title}`} onClick={() => deleteGroups(new Set([chapter.id]))}><Trash2 size={14}/></Button>
      </div>;
      })}</div>
      <div className="modal-footer">
        <Button variant="danger" disabled={!selectedGroups.size} onClick={() => deleteGroups(selectedGroups)}>删除所选{selectedGroups.size ? `（${selectedGroups.size}）` : ''}</Button>
        <Button variant="primary" onClick={finishManagingGroups}>完成</Button>
      </div>
    </Modal>
    <Modal open={dialog === 'inbox'} onOpenChange={open => { if (!open) setDialog(null); }}
      title="待整理的笔记" error={dialogError} wide={!!document?.inbox.length}
      description={document?.inbox.length
        ? '可以新建活页，也可以追加到已有活页。收录时会保留来源。'
        : document
          ? '目前还没有待整理的内容。看到想保存的 AI 回答或资料片段时，点「加入笔记」，再选「先存到待整理」。'
          : store.error ? '暂时无法读取待整理的内容。' : '正在加载待整理的内容…'}>
      {!!document?.inbox.length && <>
        <label className="notebook-form-label">整理到<select value={inboxTarget} onChange={event => setInboxTarget(event.target.value)}><option value="new">分别建立新知识点</option>{document.pages.map(page => <option key={page.id} value={page.id}>{page.title}</option>)}</select></label>{document.inbox.map(note => <section className="loose-inbox-item" key={note.id}><h3>{note.title}</h3><div><NotebookContent node={note.doc} onReference={onReference}/></div><Button onClick={() => { if (inboxTarget !== 'new' && !store.getCurrent()?.document.pages.some(page => page.id === inboxTarget)) { setDialogError('目标知识点已变化，请重新选择，待整理内容已保留。'); return; } store.update(document => { if (inboxTarget === 'new') document.pages.push({ id: note.id, title: note.title, chapterId: null, doc: note.doc }); else { const page = document.pages.find(page => page.id === inboxTarget); if (page) page.doc = appendDocument(page.doc, note.doc); } document.inbox = document.inbox.filter(item => item.id !== note.id); return document; }); void checkpoint('整理收录内容'); }}><Check size={14}/>归入笔记</Button><Button variant="ghost" onClick={() => { store.update(document => { document.inbox = document.inbox.filter(item => item.id !== note.id); document.trash.push({ id: note.id, title: note.title, chapterId: null, doc: note.doc, deletedAt: new Date().toISOString() }); return document; }); void checkpoint('待整理内容移到回收区'); }}>移到回收区</Button></section>)}
      </>}
    </Modal>
    <Modal open={dialog === 'trash'} onOpenChange={open => { if (!open) setDialog(null); }} title="活页回收区" description="移除的知识点保留在这里，可以恢复正文和来源。">{!document?.trash.length && <p>回收区是空的。</p>}{document?.trash.map(page => <div className="loose-history-row" key={page.id}><div><b>{page.title}</b><small>{new Date(page.deletedAt).toLocaleString()}</small></div><Button onClick={() => { store.update(document => { const { deletedAt: _deletedAt, ...restored } = page; document.pages.push({ ...restored, chapterId: document.chapters.some(chapter => chapter.id === page.chapterId) ? page.chapterId : null }); document.trash = document.trash.filter(item => item.id !== page.id); return document; }); void checkpoint('恢复回收区活页'); }}><RotateCcw size={14}/>恢复</Button></div>)}</Modal>
    <Modal open={dialog === 'history'} onOpenChange={open => { if (!open) setDialog(null); }} title="笔记版本记录" description="完成编辑和采用资料后留下快照，恢复时也会保留当前版本。" error={dialogError}>{!history.length && <p>完成首次编辑后，会在这里留下版本。</p>}{history.map(snapshot => <div className="loose-history-row" key={snapshot.id}><div><b>{snapshot.summary}</b><small>{new Date(snapshot.createdAt).toLocaleString()}</small></div><Button onClick={async () => { try { if (!await store.flush()) throw new Error('请先解决当前保存或同步冲突。'); const response = await workspaceFetch(`/api/notebooks/${store.data!.courseId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'restore', snapshotId: snapshot.id, revision: store.getCurrent()!.revision, requestId: crypto.randomUUID() }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error); await store.reload(); setEditing(null); setDialog(null); } catch (reason) { setDialogError(reason instanceof Error ? reason.message : '恢复失败'); } }}><RotateCcw size={14}/>恢复此版</Button></div>)}
      <div className="modal-footer"><Button variant="ghost" onClick={() => { setDialog(null); onLegacyVersions(); }}>
        <FileText size={15}/>查看旧提纲与练习版本
      </Button></div>
    </Modal>
  </section>;
}
