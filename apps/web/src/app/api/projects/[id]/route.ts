import { NextRequest, NextResponse } from 'next/server';
import { deleteProject, getProjectById, updateProject } from '@/lib/db';
import { AspectRatioSchema, ProjectMediaItemSchema, TimelineJSONSchema } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const project = getProjectById(id);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  return NextResponse.json({ project });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const patch: Parameters<typeof updateProject>[1] = {};

    if (typeof body.name === 'string' && body.name.trim()) {
      patch.name = body.name.trim();
    }
    if (typeof body.styleId === 'string' && body.styleId.trim()) {
      patch.styleId = body.styleId.trim();
    }
    if (body.aspectRatio !== undefined) {
      patch.aspectRatio = AspectRatioSchema.parse(body.aspectRatio);
    }
    if (Array.isArray(body.media)) {
      patch.media = body.media.map((m) => ProjectMediaItemSchema.parse(m));
    }
    if (body.timeline !== undefined) {
      patch.timeline = body.timeline === null ? null : TimelineJSONSchema.parse(body.timeline);
    }

    const updated = updateProject(id, patch);
    if (!updated) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    return NextResponse.json({ project: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update project';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const deleted = deleteProject(id);
  if (!deleted) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }
  return NextResponse.json({ deleted: true, id });
}
