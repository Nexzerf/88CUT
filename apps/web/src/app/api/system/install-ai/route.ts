import { NextRequest, NextResponse } from 'next/server';
import {
  getInstallerCapabilities,
  installOfflineAiPack,
  type InstallProfile,
} from '@/lib/ai-installer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(getInstallerCapabilities());
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { profile?: string };
  const profile: InstallProfile = body.profile === 'cuda' ? 'cuda' : 'cpu';
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          // client disconnected
        }
      };

      try {
        const result = await installOfflineAiPack({
          profile,
          onProgress: (evt) => send('progress', evt),
        });
        send('complete', result);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI Pack installation failed';
        send('error', { error: message });
      } finally {
        try {
          controller.close();
        } catch {
          // ignore
        }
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
