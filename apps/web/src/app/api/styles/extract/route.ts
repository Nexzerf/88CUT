import { NextRequest, NextResponse } from 'next/server';
import { extractStyleFromReferenceVideos } from '@/lib/style-extractor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const styleName = String(formData.get('name') || '').trim() || undefined;
    const rawFiles = [
      ...formData.getAll('files'),
      ...formData.getAll('file'),
    ].filter((f): f is File => f instanceof File);

    if (rawFiles.length === 0) {
      return NextResponse.json(
        { error: 'Please upload 1–2 reference videos (MP4/MOV).' },
        { status: 400 },
      );
    }

    const buffers = await Promise.all(
      rawFiles.slice(0, 2).map(async (f) => ({
        name: f.name,
        buffer: Buffer.from(await f.arrayBuffer()),
      })),
    );

    const result = await extractStyleFromReferenceVideos({
      files: buffers,
      styleName,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to extract style blueprint';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
