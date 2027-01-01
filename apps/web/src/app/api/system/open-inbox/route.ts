import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { getStorageRoot } from '@/lib/paths';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const inboxPath = path.join(getStorageRoot(), 'inbox');
  fs.mkdirSync(inboxPath, { recursive: true });

  let opened = false;
  let note = 'Opened inbox folder in OS file manager.';

  try {
    const platform = process.platform;
    if (platform === 'darwin') {
      const child = spawn('open', [inboxPath], { detached: true, stdio: 'ignore' });
      child.unref();
      opened = true;
    } else if (platform === 'win32') {
      const child = spawn('explorer', [inboxPath], { detached: true, stdio: 'ignore' });
      child.unref();
      opened = true;
    } else if (process.env.DISPLAY || process.env.WAYLAND_DISPLAY) {
      const child = spawn('xdg-open', [inboxPath], { detached: true, stdio: 'ignore' });
      child.unref();
      opened = true;
    } else {
      note = 'Headless Linux environment detected; copy the path below to open locally.';
    }
  } catch {
    note = 'Could not launch OS file explorer automatically; copy the path below.';
  }

  return NextResponse.json({
    opened,
    inboxPath,
    note,
  });
}
