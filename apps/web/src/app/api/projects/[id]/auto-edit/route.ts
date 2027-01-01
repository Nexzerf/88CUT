import { NextRequest } from 'next/server';
import { runAutoEditPipeline } from '@/lib/auto-editor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };

      try {
        const result = await runAutoEditPipeline(id, (evt) => {
          send('progress', evt);
        });
        send('complete', {
          project: result.project,
          timeline: result.timeline,
          provider: result.provider,
          warnings: result.warnings,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Auto-edit failed';
        send('error', { error: message });
      } finally {
        controller.close();
      }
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
