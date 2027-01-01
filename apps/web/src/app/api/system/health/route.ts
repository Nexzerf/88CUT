import path from 'node:path';
import { NextResponse } from 'next/server';
import { checkOllamaHealth } from '@/lib/ai-provider';
import { getSettings, listStyles } from '@/lib/db';
import { isDriveConfigured } from '@/lib/drive';
import { checkFfmpegAvailable } from '@/lib/ffprobe';
import { getStorageRoot } from '@/lib/paths';
import { getQueueSnapshot } from '@/lib/queue-worker';
import { ensureWatchFolderSynced } from '@/lib/watch-folder';
import { checkWorkerHealth } from '@/lib/worker-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  await ensureWatchFolderSynced();
  const settings = getSettings();
  const [worker, ffmpeg, ollama] = await Promise.all([
    checkWorkerHealth(),
    checkFfmpegAvailable(),
    checkOllamaHealth(settings.ollamaBaseUrl),
  ]);

  const queue = getQueueSnapshot();
  return NextResponse.json({
    status: 'ok',
    storageRoot: getStorageRoot(),
    inboxPath: path.join(getStorageRoot(), 'inbox'),
    stylesCount: listStyles().length,
    ffmpeg,
    worker: worker ?? { status: 'offline' },
    ollama,
    driveConfigured: isDriveConfigured(),
    watcherActive: queue.watcherActive,
    queuePaused: queue.queuePaused,
  });
}
