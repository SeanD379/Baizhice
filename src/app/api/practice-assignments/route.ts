import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withBasePath } from '@/lib/base-path';
import { claimPracticeAssignment, publishPracticeAssignment } from '@/lib/practice-assignment';
import { practiceLocation } from '@/lib/practice-hub';
import { checkOrigin, errorResponse } from '@/lib/server';
import { workspaceContext } from '@/lib/workspace-context';
import { withWorkspace } from '@/lib/workspace-scope';

export const runtime = 'nodejs';

const assignmentAction = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('publish'),
    courseId: z.string().min(1).max(100),
    bankId: z.string().min(1).max(100),
    revision: z.number().int().positive(),
    confirmed: z.literal(true),
  }),
  z.object({ action: z.literal('claim'), token: z.string().regex(/^[a-f0-9]{32}$/) }),
]);

export const POST = withWorkspace(async (request: Request) => {
  const scope = workspaceContext.getStore();
  if (!scope || scope.kind === 'guest') {
    return NextResponse.json({ error: '请登录账号后发布或领取练习。' }, { status: 403 });
  }
  try {
    checkOrigin(request);
    const input = assignmentAction.parse(await request.json());
    if (input.action === 'publish') {
      const { token } = await publishPracticeAssignment(input.courseId, input.bankId, input.revision);
      return NextResponse.json({ url: withBasePath(`/practice-share/${token}`) });
    }
    const { courseId, materialId } = await claimPracticeAssignment(input.token);
    return NextResponse.json({ url: practiceLocation(courseId, { section: 'papers', activity: 'practice', materialId }) });
  } catch (error) {
    return errorResponse(error);
  }
});
