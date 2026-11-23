import { z } from 'zod';
import { getPracticeCollection, listPracticeCollections, mergePracticeCollections } from '@/lib/practice-collection-store';
import { checkOrigin, errorResponse } from '@/lib/server';
import { withWorkspace } from '@/lib/workspace-scope';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const id = z.string().min(1).max(300);
const scope = z.object({ courseId: z.string().min(1).max(100), destination: z.enum(['knowledge', 'mistakes']) });
const query = scope.extend({ id: id.optional() });
const merge = scope.extend({ collectionIds: z.array(id).min(2).max(100), choices: z.record(id, id).optional() });
const noStore = { headers: { 'cache-control': 'no-store' } };

export const GET = withWorkspace(async (request: Request) => {
  try {
    checkOrigin(request);
    const { courseId, destination, id } = query.parse(Object.fromEntries(new URL(request.url).searchParams));
    if (id) return Response.json({ collection: await getPracticeCollection(courseId, id, destination) }, noStore);
    return Response.json({ collections: await listPracticeCollections(courseId, destination) }, noStore);
  } catch (error) { return errorResponse(error); }
});

export const POST = withWorkspace(async (request: Request) => {
  try {
    checkOrigin(request);
    const { courseId, destination, collectionIds, choices } = merge.parse(await request.json());
    return Response.json(await mergePracticeCollections(courseId, destination, collectionIds, choices), noStore);
  } catch (error) { return errorResponse(error); }
});
