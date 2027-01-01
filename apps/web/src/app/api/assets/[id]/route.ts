import fs from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { deleteAsset, getAssetById, updateAssetMetadata } from '@/lib/db';
import { getAiWorkerUrl, resolveStoragePath, toMediaApiUrl } from '@/lib/paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const asset = getAssetById(id);
  if (!asset) {
    return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  }
  return NextResponse.json({ asset: { ...asset, url: toMediaApiUrl(asset.filePath) } });
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  // Rescan BPM/beat grid for a BGM asset
  const { id } = await context.params;
  const asset = getAssetById(id);
  if (!asset) {
    return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  }
  if (asset.type !== 'bgm') {
    return NextResponse.json({ error: 'Beat scanning is only supported for BGM assets' }, { status: 400 });
  }

  const absPath = resolveStoragePath(asset.filePath);
  try {
    const res = await fetch(`${getAiWorkerUrl()}/audio/beats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_path: absPath }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const txt = await res.text();
      return NextResponse.json({ error: `AI worker beat scan failed: ${txt}` }, { status: 502 });
    }
    const data = (await res.json()) as { bpm?: number; beat_times_sec?: number[] };
    const updated = updateAssetMetadata(id, {
      bpm: typeof data.bpm === 'number' && data.bpm > 0 ? Math.round(data.bpm * 10) / 10 : undefined,
      beatTimesSec: Array.isArray(data.beat_times_sec) ? data.beat_times_sec : undefined,
    });
    return NextResponse.json({
      asset: updated ? { ...updated, url: toMediaApiUrl(updated.filePath) } : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Beat scan failed';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const removed = deleteAsset(id);
  if (!removed) {
    return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  }

  try {
    const absPath = resolveStoragePath(removed.filePath);
    await fs.unlink(absPath);
  } catch {
    // ignore missing file
  }

  return NextResponse.json({ deleted: true, id });
}
