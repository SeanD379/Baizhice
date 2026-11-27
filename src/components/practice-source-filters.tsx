'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { documentLabel } from '@/lib/document-labels';
import type { Folder, Material } from '@/lib/types';
import styles from './practice-source-filters.module.css';

export function usePracticeSources(materials: Material[], folders: Folder[] = [], disabled = false) {
  const [query, setQuery] = useState('');
  const [folderFilter, setFolderFilter] = useState('');
  const [fileType, setFileType] = useState('');
  const foldersById = new Map(folders.map(folder => [folder.id, folder]));
  const foldersInResults = new Map<string, string>();
  const sources = materials.map(material => {
    const path: Folder[] = [];
    let folder = material.folderId ? foldersById.get(material.folderId) : undefined;
    while (folder && !path.includes(folder) && folder.courseId === material.courseId) {
      path.unshift(folder);
      folder = folder.parentId ? foldersById.get(folder.parentId) : undefined;
    }
    const names = path.map(item => item.name);
    path.forEach((item, index) => foldersInResults.set(item.id, names.slice(0, index + 1).join(' / ')));
    return { material, path, pathName: names.join(' / ') || '未分类', type: documentLabel(material.mime) };
  });
  const options = Array.from(foldersInResults).sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'));
  const types = [...new Set(sources.map(source => source.type))];
  const selectedFolder = folderFilter === 'uncategorized' || foldersInResults.has(folderFilter) ? folderFilter : '';
  const selectedType = types.includes(fileType) ? fileType : '';
  const needle = query.trim().normalize('NFKC').toLowerCase();
  const isFiltered = !!(needle || selectedFolder || selectedType);
  const visible = sources.filter(({ material, path, pathName, type }) => {
    const inFolder = !selectedFolder || (selectedFolder === 'uncategorized' ? !path.length : path.some(folder => folder.id === selectedFolder));
    const matchesQuery = !needle || [material.name, material.chapter, pathName, type].some(value => value.normalize('NFKC').toLowerCase().includes(needle));
    return inFolder && matchesQuery && (!selectedType || type === selectedType);
  }).map(source => source.material);
  const paths = new Map(sources.map(source => [source.material.id, source.pathName]));
  const pathFor = (material: Material) => paths.get(material.id) ?? '未分类';
  const optionsFor = (selectedId: string) => {
    const current = materials.find(material => material.id === selectedId);
    return <>
      {current && !visible.includes(current) && <option value={current.id}>{current.name}（当前选择）</option>}
      {visible.map(material => <option key={material.id} value={material.id}>{material.name}{pathFor(material) !== '未分类' ? ` · ${pathFor(material)}` : ''}</option>)}
    </>;
  };
  const controls = (materials.length > 1 || isFiltered) && <div className={styles.filters} role="group" aria-label="资料筛选">
    <div className={styles.fields}>
      <label className={styles.search}><Search size={16} aria-hidden="true"/><input type="search" aria-label="搜索练习资料" placeholder="搜索文件、章节或文件夹" value={query} disabled={disabled} onChange={event => setQuery(event.target.value)}/></label>
      {options.length > 0 && <select aria-label="筛选资料文件夹" value={selectedFolder} disabled={disabled} onChange={event => setFolderFilter(event.target.value)}>
        <option value="">全部文件夹</option>
        {sources.some(source => !source.path.length) && <option value="uncategorized">未分类</option>}
        {options.map(([id, path]) => <option key={id} value={id}>{path}</option>)}
      </select>}
      {types.length > 1 && <select aria-label="筛选资料格式" value={selectedType} disabled={disabled} onChange={event => setFileType(event.target.value)}>
        <option value="">全部格式</option>
        {types.map(type => <option key={type} value={type}>{type}</option>)}
      </select>}
      {isFiltered && <button type="button" onClick={() => { setQuery(''); setFolderFilter(''); setFileType(''); }} disabled={disabled}>清除筛选</button>}
    </div>
    <p role="status">{isFiltered ? visible.length ? `显示 ${visible.length} / ${materials.length} 份资料` : '未找到符合条件的资料' : `共 ${materials.length} 份资料`}</p>
  </div>;
  return { visible, controls, isFiltered, pathFor, optionsFor };
}
