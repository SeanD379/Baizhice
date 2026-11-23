'use client';

import { useEffect, useState } from 'react';
import { workspaceFetch } from '@/lib/workspace-storage';
import { Button } from './ui/button';
import { Modal } from './ui/modal';

async function requestAssignment(body: object) {
  const response = await workspaceFetch('/api/practice-assignments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '练习操作未完成，请重试。');
  return result.url as string;
}

export function PracticeAssignmentPublish({ courseId, bankId, revision, title, questionCount }: {
  courseId: string; bankId: string; revision: number; title: string; questionCount: number;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [url, setUrl] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function publish() {
    setBusy(true);
    setError('');
    try {
      const relative = await requestAssignment({ action: 'publish', courseId, bankId, revision, confirmed: true });
      setUrl(new URL(relative, window.location.origin).href);
    } catch (error) {
      setError(error instanceof Error ? error.message : '发布未完成，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(url); setMessage('已复制领取链接。'); }
    catch { setMessage('可选中上方链接手动复制。'); }
  }

  function changeOpen(value: boolean) {
    if (busy) return;
    setOpen(value);
    if (value) {
      setConfirmed(false);
      setUrl('');
      setMessage('');
      setError('');
    }
  }

  return <>
    <Button size="sm" onClick={() => changeOpen(true)}>发布给学生</Button>
    <Modal open={open} onOpenChange={changeOpen} title="发布练习" description={`${title} · ${questionCount} 道原题`} error={error}>
      {url ? <>
        <label>领取链接<input readOnly value={url} onFocus={event => event.target.select()}/></label>
        {message && <p role="status">{message}</p>}
        <div className="modal-footer"><Button onClick={() => changeOpen(false)}>完成</Button><Button variant="primary" onClick={() => void copy()}>复制链接</Button></div>
      </> : <>
        <p>持链接的登录用户可以领取这份原卷及其参考答案。每次发布生成独立版本。</p>
        <label className="study-check"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={busy}/>我已核对题目与答案，同意分享这份原卷</label>
        <div className="modal-footer"><Button onClick={() => changeOpen(false)} disabled={busy}>取消</Button><Button variant="primary" disabled={!confirmed || busy} onClick={() => void publish()}>{busy ? '正在发布' : '生成领取链接'}</Button></div>
      </>}
    </Modal>
  </>;
}

export function PracticeAssignmentClaim({ token }: { token: string }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setReady(true); }, []);
  async function claim() {
    setBusy(true);
    setError('');
    try {
      window.location.assign(await requestAssignment({ action: 'claim', token }));
    } catch (error) {
      setError(error instanceof Error ? error.message : '领取未完成，请重试。');
      setBusy(false);
    }
  }
  return <>
    <Button variant="primary" disabled={!ready || busy} onClick={() => void claim()}>{busy ? '正在领取' : '领取并练习'}</Button>
    {error && <p role="alert">{error}</p>}
  </>;
}
