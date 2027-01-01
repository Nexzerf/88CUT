import { NextRequest } from 'next/server';
import { renderProjectToMp4 } from '@/lib/renderer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const body = (await req.json().catch(() => ({}))) as { uploadToDrive?: boolean };
  const baseUrl = req.nextUrl.origin;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        );
      };

      try {
        const result = await renderProjectToMp4({
          projectId: id,
          baseUrl,
          uploadToDrive: body.uploadToDrive,
          onProgress: (evt) => send('progress', evt),
        });
        send('complete', result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Render failed';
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
