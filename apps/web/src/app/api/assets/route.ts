import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { createAsset, generateId, listAssets } from '@/lib/db';
import { probeMediaFile } from '@/lib/ffprobe';
import { getAiWorkerUrl, resolveStoragePath, sanitizeFilename, toMediaApiUrl } from '@/lib/paths';
import { AssetTypeSchema, type AssetType } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_EXT: Record<AssetType, string[]> = {
  sfx: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'],
  bgm: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'],
  font: ['.ttf', '.otf', '.woff', '.woff2'],
  lut: ['.cube'],
};

const TYPE_DIR: Record<AssetType, string> = {
  sfx: 'assets/sfx',
  bgm: 'assets/bgm',
  font: 'assets/fonts',
  lut: 'assets/luts',
};

async function scanBgmBeats(absPath: string): Promise<{ bpm?: number; beatTimesSec?: number[] }> {
  try {
    const res = await fetch(`${getAiWorkerUrl()}/audio/beats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file_path: absPath }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) return {};
    const data = (await res.json()) as { bpm?: number; beat_times_sec?: number[] };
    return {
      bpm: typeof data.bpm === 'number' && data.bpm > 0 ? Math.round(data.bpm * 10) / 10 : undefined,
      beatTimesSec: Array.isArray(data.beat_times_sec) ? data.beat_times_sec : undefined,
    };
  } catch {
    return {};
  }
}

export async function GET(req: NextRequest) {
  const typeParam = req.nextUrl.searchParams.get('type');
  let type: AssetType | undefined;
  if (typeParam) {
    const parsed = AssetTypeSchema.safeParse(typeParam);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid asset type' }, { status: 400 });
    }
    type = parsed.data;
  }

  const assets = listAssets(type).map((asset) => ({
    ...asset,
    url: toMediaApiUrl(asset.filePath),
  }));
  return NextResponse.json({ assets });
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const rawType = String(formData.get('type') || '');
    const customName = String(formData.get('name') || '').trim();
    const rawTags = String(formData.get('tags') || '').trim();
    const mood = String(formData.get('mood') || '').trim() || undefined;

    const parsedType = AssetTypeSchema.safeParse(rawType);
    if (!parsedType.success) {
      return NextResponse.json(
        { error: 'Invalid asset type. Expected sfx, bgm, font, or lut.' },
        { status: 400 },
      );
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Missing file upload' }, { status: 400 });
    }

    const type = parsedType.data;
    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXT[type].includes(ext)) {
      return NextResponse.json(
        { error: `Unsupported file extension ${ext} for ${type}. Allowed: ${ALLOWED_EXT[type].join(', ')}` },
        { status: 400 },
      );
    }

    const id = generateId(type);
    const safeName = sanitizeFilename(file.name);
    const relPath = `${TYPE_DIR[type]}/${id}_${safeName}`;
    const absPath = resolveStoragePath(relPath);

    await fs.mkdir(path.dirname(absPath), { recursive: true });
    const bytes = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(absPath, bytes);

    let durationSec: number | undefined;
    let bpm: number | undefined;
    let beatTimesSec: number[] | undefined;

    if (type === 'sfx' || type === 'bgm') {
      const info = await probeMediaFile(absPath);
      if (info.durationSec > 0) {
        durationSec = Math.round(info.durationSec * 100) / 100;
      }
    }

    if (type === 'bgm') {
      const beatData = await scanBgmBeats(absPath);
      bpm = beatData.bpm;
      beatTimesSec = beatData.beatTimesSec;
    }

    const tags = rawTags
      ? rawTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      : [];

    const displayName = customName || path.basename(file.name, ext);
    const asset = createAsset({
      id,
      type,
      name: displayName,
      filePath: relPath,
      durationSec,
      bpm,
      beatTimesSec,
      tags,
      mood,
    });

    return NextResponse.json(
      { asset: { ...asset, url: toMediaApiUrl(asset.filePath) } },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to upload asset';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
