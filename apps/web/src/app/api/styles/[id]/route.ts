import { NextRequest, NextResponse } from 'next/server';
import { deleteStyle, getStyleById, saveStyle } from '@/lib/db';
import { StyleBlueprintSchema } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const style = getStyleById(id);
  if (!style) {
    return NextResponse.json({ error: 'Style not found' }, { status: 404 });
  }
  return NextResponse.json({ style });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const existing = getStyleById(id);
  if (!existing) {
    return NextResponse.json({ error: 'Style not found' }, { status: 404 });
  }
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const merged = StyleBlueprintSchema.parse({ ...existing, ...body, id });
    const saved = saveStyle(merged, Boolean(body.isDefault));
    return NextResponse.json({ style: saved });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid style update';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const ok = deleteStyle(id);
  if (!ok) {
    return NextResponse.json(
      { error: 'Style not found or cannot delete default style' },
      { status: 400 },
    );
  }
  return NextResponse.json({ deleted: true, id });
}
