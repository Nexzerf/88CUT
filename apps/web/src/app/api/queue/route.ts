import { NextRequest, NextResponse } from 'next/server';
import { updateSettings } from '@/lib/db';
import {
  approveAllAwaitingReviewJobs,
  emitQueueSnapshot,
  getQueueSnapshot,
  setQueuePaused,
} from '@/lib/queue-worker';
import { ensureWatchFolderSynced, scanInboxNow } from '@/lib/watch-folder';
import { AutomationModeSchema } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureWatchFolderSynced();
  return NextResponse.json(getQueueSnapshot());
}

export async function POST(req: NextRequest) {
  await ensureWatchFolderSynced();
  try {
    const body = (await req.json()) as {
      action: 'toggleWatchFolder' | 'togglePause' | 'setAutomationMode' | 'approveAll' | 'scanNow';
      enabled?: boolean;
      paused?: boolean;
      automationMode?: string;
    };

    switch (body.action) {
      case 'toggleWatchFolder': {
        updateSettings({ watchFolderEnabled: Boolean(body.enabled) });
        await ensureWatchFolderSynced();
        emitQueueSnapshot();
        return NextResponse.json(getQueueSnapshot());
      }
      case 'togglePause': {
        setQueuePaused(Boolean(body.paused));
        return NextResponse.json(getQueueSnapshot());
      }
      case 'setAutomationMode': {
        const mode = AutomationModeSchema.parse(body.automationMode);
        updateSettings({ automationMode: mode });
        emitQueueSnapshot();
        return NextResponse.json(getQueueSnapshot());
      }
      case 'approveAll': {
        const count = approveAllAwaitingReviewJobs();
        return NextResponse.json({ approvedCount: count, ...getQueueSnapshot() });
      }
      case 'scanNow': {
        await scanInboxNow();
        return NextResponse.json(getQueueSnapshot());
      }
      default:
        return NextResponse.json({ error: 'Unknown queue action' }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Queue action failed' },
      { status: 400 },
    );
  }
}
