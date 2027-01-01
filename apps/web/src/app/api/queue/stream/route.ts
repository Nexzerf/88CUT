import { NextRequest } from 'next/server';
import { getQueueEmitter, type QueueSnapshotEvent } from '@/lib/queue-events';
import { getQueueSnapshot } from '@/lib/queue-worker';
import { ensureWatchFolderSynced } from '@/lib/watch-folder';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  await ensureWatchFolderSynced();
  const encoder = new TextEncoder();
  const emitter = getQueueEmitter();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const safeSend = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          closed = true;
        }
      };

      // Send immediate initial snapshot
      safeSend('snapshot', getQueueSnapshot());

      const onSnapshot = (snap: QueueSnapshotEvent) => {
        safeSend('snapshot', snap);
      };
      emitter.on('snapshot', onSnapshot);

      const heartbeat = setInterval(() => {
        if (!closed) {
          try {
            controller.enqueue(encoder.encode(': heartbeat\n\n'));
          } catch {
            closed = true;
          }
        }
      }, 20_000);

      req.signal.addEventListener('abort', () => {
        closed = true;
        clearInterval(heartbeat);
        emitter.off('snapshot', onSnapshot);
        try {
          controller.close();
        } catch {
          // ignore already closed
        }
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
