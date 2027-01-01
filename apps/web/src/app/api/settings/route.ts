import { NextRequest, NextResponse } from 'next/server';
import { getSettings, updateSettings } from '@/lib/db';
import type { AppSettings } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Keys can be written here but are never sent back. */
function withoutSecrets(settings: AppSettings) {
  const { geminiApiKey, googleClientSecret, googleRefreshToken, ...rest } = settings;
  return {
    ...rest,
    hasGeminiApiKey: geminiApiKey !== '',
    hasGoogleDrive: googleClientSecret !== '' && googleRefreshToken !== '',
  };
}

export async function GET() {
  return NextResponse.json({ settings: withoutSecrets(getSettings()) });
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const updated = updateSettings(body);
    return NextResponse.json({ settings: withoutSecrets(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid settings payload';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
