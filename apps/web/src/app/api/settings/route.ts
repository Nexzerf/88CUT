import { NextRequest, NextResponse } from 'next/server';
import { getSettings, updateSettings } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ settings: getSettings() });
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const updated = updateSettings(body);
    return NextResponse.json({ settings: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid settings payload';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
