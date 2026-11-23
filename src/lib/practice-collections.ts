import type { OriginalQuestion } from './question-bank-types';

export type CollectionDestination = 'knowledge' | 'mistakes';
export type PracticeCollectionSummary = {
  id: string;
  sourceMaterialId: string;
  name: string;
  destination: CollectionDestination;
  count: number;
  ordinal: number;
  createdAt: string;
};
export type PracticeCollection = PracticeCollectionSummary & { questions: OriginalQuestion[] };
export type PracticeCollectionConflict = {
  questionId: string;
  versions: { collectionId: string; collectionName: string; question: OriginalQuestion }[];
};
