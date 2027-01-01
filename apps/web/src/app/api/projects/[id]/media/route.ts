import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { generateId, getProjectById, updateProject } from '@/lib/db';
import { probeMediaFile } from '@/lib/ffprobe';
import { resolveStoragePath, sanitizeFilename, toMediaApiUrl } from '@/lib/paths';
import type { ProjectMediaItem } from '@/types/timeline';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const project = getProjectById(id);
  if (!project) {
    return NextResponse.json({ error: 'Project not found' }, { status: 404 });
  }

  try {
    const formData = await req.formData();
    const files = formData.getAll('files').filter((f): f is File => f instanceof File);
    const singleFile = formData.get('file');
    if (singleFile instanceof File) files.push(singleFile);

    if (files.length === 0) {
      return NextResponse.json({ error: 'No video files uploaded' }, { status: 400 });
    }

    const roleOverride = String(formData.get('role') || '');
    const added: ProjectMediaItem[] = [];

    for (const file of files) {
      const ext = path.extname(file.name).toLowerCase();
      if (!VIDEO_EXTS.has(ext)) continue;

      const mediaId = generateId('clip');
      const safeName = sanitizeFilename(file.name);
      const relPath = `uploads/${project.id}/${mediaId}_${safeName}`;
      const absPath = resolveStoragePath(relPath);

      await fs.mkdir(path.dirname(absPath), { recursive: true });
      const buf = Buffer.from(await file.arrayBuffer());
      await fs.writeFile(absPath, buf);

      const probe = await probeMediaFile(absPath);
      const role: ProjectMediaItem['role'] =
        roleOverride === 'a-roll' || roleOverride === 'b-roll'
          ? roleOverride
          : probe.hasAudio
            ? 'a-roll'
            : 'b-roll';

      added.push({
        id: mediaId,
        name: file.name,
        filePath: relPath,
        role,
        durationSec: Math.round(probe.durationSec * 100) / 100,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        hasAudio: probe.hasAudio,
        sizeBytes: buf.length,
      });
    }

    if (added.length === 0) {
      return NextResponse.json(
        { error: 'No supported video files (.mp4, .mov, .webm, .mkv) found' },
        { status: 400 },
      );
    }

    const updated = updateProject(id, {
      media: [...project.media, ...added],
    });

    return NextResponse.json(
      {
        project: updated,
        added: added.map((m) => ({ ...m, url: toMediaApiUrl(m.filePath) })),
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Media upload failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
