import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import PracticeSharePage from './page';

vi.mock('@/lib/current-session', () => ({
  currentLearningSession: async () => ({ guest: true }),
}));
vi.mock('@/lib/practice-assignment', () => ({
  readPracticeAssignmentSummary: async () => ({ title: '时态练习.txt', questionCount: 1 }),
}));

it('shows a readable exercise title and separate workbench and sign-in links for a guest', async () => {
  const token = 'a'.repeat(32);
  const markup = renderToStaticMarkup(await PracticeSharePage({ params: Promise.resolve({ token }) }));
  expect(markup).toContain('时态练习</h1>');
  expect(markup).toContain('href="/login?next=%2Fpractice-share%2F'+token+'"');
  expect(markup).toMatch(/href="\/"[^>]*>学习工作台/);
});
