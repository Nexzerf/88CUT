import { NextRequest, NextResponse } from 'next/server';
import {
  approveBatchJobForRender,
  cancelBatchJob,
  getQueueSnapshot,
  retryBatchJob,
} from '@/lib/queue-worker';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const body = (await req.json()) as { action: 'cancel' | 'retry' | 'approve' };

    let job = null;
    if (body.action === 'cancel') {
      job = cancelBatchJob(id);
    } else if (body.action === 'retry') {
      job = retryBatchJob(id);
    } else if (body.action === 'approve') {
      job = approveBatchJobForRender(id);
    } else {
      return NextResponse.json({ error: 'Unknown job action' }, { status: 400 });
    }

    if (!job) {
      return NextResponse.json({ error: 'Job not found or invalid state transition' }, { status: 404 });
    }
    return NextResponse.json({ job, ...getQueueSnapshot() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Job action failed' },
      { status: 400 },
    );
  }
}
