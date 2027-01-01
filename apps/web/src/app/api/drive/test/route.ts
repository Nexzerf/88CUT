import { NextRequest, NextResponse } from 'next/server';
import { testDriveConnection } from '@/lib/drive';
import type { AppSettings } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as Partial<AppSettings>;
    const result = await testDriveConnection(body);
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Drive test failed' },
      { status: 500 },
    );
  }
}
