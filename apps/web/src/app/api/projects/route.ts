import { NextRequest, NextResponse } from 'next/server';
import { createProject, getDefaultStyle, listProjects } from '@/lib/db';
import { AspectRatioSchema, createEmptyTimeline } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ projects: listProjects() });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const defaultStyle = getDefaultStyle();
    const name = String(body.name || `Project ${new Date().toISOString().slice(0, 10)}`).trim();
    const styleId = typeof body.styleId === 'string' && body.styleId ? body.styleId : defaultStyle.id;
    const aspectRatio = AspectRatioSchema.safeParse(body.aspectRatio).success
      ? AspectRatioSchema.parse(body.aspectRatio)
      : defaultStyle.aspectRatio;

    const project = createProject({
      name,
      styleId,
      aspectRatio,
      timeline: createEmptyTimeline(aspectRatio, styleId),
      status: 'draft',
    });

    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create project';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
