import { NextRequest, NextResponse } from 'next/server';
import { generateId, listStyles, saveStyle } from '@/lib/db';
import { DEFAULT_STYLE_BLUEPRINT } from '@/lib/default-style';
import { StyleBlueprintSchema } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || `style-${Date.now()}`
  );
}

export async function GET() {
  return NextResponse.json({ styles: listStyles() });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const name = String(body.name || 'Untitled Style').trim();
    const id = typeof body.id === 'string' && body.id ? body.id : generateId('style');
    const slug =
      typeof body.slug === 'string' && body.slug
        ? slugify(body.slug)
        : slugify(name);

    const parsed = StyleBlueprintSchema.parse({
      ...DEFAULT_STYLE_BLUEPRINT,
      ...body,
      pacing: {
        ...DEFAULT_STYLE_BLUEPRINT.pacing,
        ...(typeof body.pacing === 'object' && body.pacing ? body.pacing : {}),
      },
      cameraMotion: {
        ...DEFAULT_STYLE_BLUEPRINT.cameraMotion,
        ...(typeof body.cameraMotion === 'object' && body.cameraMotion ? body.cameraMotion : {}),
      },
      captionStyle: {
        ...DEFAULT_STYLE_BLUEPRINT.captionStyle,
        ...(typeof body.captionStyle === 'object' && body.captionStyle ? body.captionStyle : {}),
      },
      brollRules: {
        ...DEFAULT_STYLE_BLUEPRINT.brollRules,
        ...(typeof body.brollRules === 'object' && body.brollRules ? body.brollRules : {}),
      },
      transitionRules: {
        ...DEFAULT_STYLE_BLUEPRINT.transitionRules,
        ...(typeof body.transitionRules === 'object' && body.transitionRules
          ? body.transitionRules
          : {}),
      },
      audioRules: {
        ...DEFAULT_STYLE_BLUEPRINT.audioRules,
        ...(typeof body.audioRules === 'object' && body.audioRules ? body.audioRules : {}),
      },
      colorStyle: {
        ...DEFAULT_STYLE_BLUEPRINT.colorStyle,
        ...(typeof body.colorStyle === 'object' && body.colorStyle ? body.colorStyle : {}),
      },
      id,
      slug,
      name,
    });
    const saved = saveStyle(parsed, Boolean(body.isDefault));
    return NextResponse.json({ style: saved }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid style blueprint';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
