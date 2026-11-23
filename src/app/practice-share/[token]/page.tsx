import { redirect } from 'next/navigation';
import { ArrowRight, FileText, LayoutGrid } from 'lucide-react';
import { PracticeAssignmentClaim } from '@/components/practice-assignment';
import SpotlightCard from '@/components/react-bits/SpotlightCard';
import { withBasePath } from '@/lib/base-path';
import { currentLearningSession } from '@/lib/current-session';
import { readPracticeAssignmentSummary } from '@/lib/practice-assignment';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

export default async function PracticeSharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const assignment = await readPracticeAssignmentSummary(token);
  const login = `/login?next=${encodeURIComponent(withBasePath(`/practice-share/${token}`))}`;
  const session = assignment ? await currentLearningSession() : null;
  if (assignment && !session) redirect(login);
  const title = assignment?.title.replace(/\.(?:pdf|docx|pptx|txt|png|jpe?g)$/i, '') || assignment?.title;

  return <div className={styles.page}>
    <header className={styles.header}>
      <div className={styles.brand}>
        <img src={withBasePath('/brand/baizhice-symbol-blue.png')} alt="" width={32} height={32}/>
        <span>百知册</span>
      </div>
      <a className={`btn btn-secondary ${styles.workbench}`} href={withBasePath('/')}>学习工作台<LayoutGrid size={15} aria-hidden="true"/></a>
    </header>
    <main className={styles.main}>
      <SpotlightCard className={styles.card} spotlightColor="var(--theme-success)" intensity={0.08} borderGlow={0.25} ambient={false} flare={false}>
        <span className={styles.icon} aria-hidden="true"><FileText size={25}/></span>
        <h1>{title || '练习链接已失效或不存在'}</h1>
        {assignment && <>
          <p className={styles.count}>{assignment.questionCount} 道原题</p>
          <div className={styles.actions}>
            {session?.guest ? <>
              <a className="btn btn-primary" href={withBasePath(login)}>登录后领取练习<ArrowRight size={16} aria-hidden="true"/></a>
              <p>登录成功后会回到这份练习。</p>
            </> : <PracticeAssignmentClaim token={token}/>}
          </div>
        </>}
      </SpotlightCard>
    </main>
  </div>;
}
