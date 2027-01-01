'use client';

/** Sends finished clips to the user's own Google Drive, straight from this device. */

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const DRIVE_FOLDER_NAME = '88CUT งานส่ง';

export class DriveError extends Error {
  constructor(
    readonly reason: 'not-connected' | 'full' | 'network' | 'refused',
    message: string,
  ) {
    super(message);
  }
}

const notConnected = () => new DriveError('not-connected', 'ต้องเชื่อม Google Drive ใหม่อีกครั้งครับ');
const noNetwork = () => new DriveError('network', 'เน็ตหลุดระหว่างส่ง กดลองใหม่ได้เลย ไฟล์ยังอยู่ครบครับ');

export interface DriveSession {
  configured: boolean;
  connected: boolean;
}

export async function driveSession(): Promise<DriveSession> {
  try {
    const res = await fetch('/drive/session', { cache: 'no-store' });
    if (res.ok) return (await res.json()) as DriveSession;
  } catch {
    // Offline: nothing can be sent now anyway.
  }
  return { configured: false, connected: false };
}

let token: { value: string; until: number } | null = null;

async function accessToken(fresh = false): Promise<string> {
  if (!fresh && token && token.until > Date.now() + 60_000) return token.value;
  token = null;
  const res = await fetch('/drive/session', { method: 'POST', cache: 'no-store' }).catch(() => null);
  if (!res) throw noNetwork();
  if (res.status === 401) throw notConnected();
  if (!res.ok) throw noNetwork();
  const body = (await res.json()) as { token: string; expiresInSec: number };
  token = { value: body.token, until: Date.now() + body.expiresInSec * 1000 };
  return body.token;
}

/** Opens Google's sign-in. Must be called directly from a tap, or the window is blocked. */
export function connectDrive(signal?: AbortSignal): Promise<'connected' | 'cancelled' | 'no-permission' | 'failed' | 'blocked'> {
  const channel = new BroadcastChannel('88cut-drive');
  // The app is isolated from other windows, so the returned handle says nothing useful
  // once Google's page has loaded. Only a null here means "blocked".
  const win = window.open('/drive/login', '_blank', 'popup,width=520,height=680');
  if (!win) {
    channel.close();
    return Promise.resolve('blocked');
  }
  return new Promise((resolve) => {
    const done = (r: 'connected' | 'cancelled' | 'no-permission' | 'failed') => {
      channel.close();
      token = null;
      resolve(r);
    };
    channel.onmessage = (e) => done(e.data);
    signal?.addEventListener('abort', () => done('cancelled'), { once: true });
  });
}

export async function disconnectDrive(): Promise<void> {
  token = null;
  await fetch('/drive/session', { method: 'DELETE' });
}

async function call(url: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const auth = await accessToken();
  const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${auth}` } }).catch(() => null);
  if (!res) throw noNetwork();
  if (res.status === 401 && retry) {
    await accessToken(true);
    return call(url, init, false);
  }
  if (res.ok) return res;
  const text = await res.text().catch(() => '');
  if (/storageQuotaExceeded|teamDriveFileLimitExceeded/.test(text)) {
    throw new DriveError('full', 'พื้นที่ Google Drive เต็มแล้ว ลบไฟล์เก่าออกก่อนนะครับ');
  }
  if (res.status === 401) throw notConnected();
  if (/accessNotConfigured|SERVICE_DISABLED/.test(text)) {
    throw new DriveError('refused', 'ยังไม่ได้เปิด Google Drive API ในโปรเจกต์ Google Cloud ครับ');
  }
  console.warn('[88CUT] Drive answered', res.status, text.slice(0, 300));
  if (res.status >= 500) throw noNetwork();
  throw new DriveError('refused', `Google Drive ไม่รับไฟล์ (${res.status}) ลองใหม่อีกครั้งครับ`);
}

export async function driveAccountEmail(): Promise<string | null> {
  try {
    const res = await call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    return ((await res.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? null;
  } catch {
    return null;
  }
}

/** The app's own folder. It can be renamed, moved or shared; the hidden mark finds it again. */
async function deliveryFolder(): Promise<string> {
  const q = `mimeType='application/vnd.google-apps.folder' and trashed=false and appProperties has { key='app' and value='88cut-delivery' }`;
  const found = await call(`${FILES}?${new URLSearchParams({ q, fields: 'files(id)', orderBy: 'createdTime', pageSize: '1' })}`);
  const existing = ((await found.json()) as { files: Array<{ id: string }> }).files[0];
  if (existing) return existing.id;
  const made = await call(`${FILES}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      appProperties: { app: '88cut-delivery' },
    }),
  });
  return ((await made.json()) as { id: string }).id;
}

interface Sent {
  status: number;
  range: string | null;
  body: string;
}

function put(url: string, data: Blob | null, range: string, onBytes: (n: number) => void, signal?: AbortSignal): Promise<Sent> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Range', range);
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () => resolve({ status: xhr.status, range: xhr.getResponseHeader('Range'), body: xhr.responseText });
    xhr.onerror = () => reject(noNetwork());
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    xhr.onloadend = () => signal?.removeEventListener('abort', abort);
    signal?.addEventListener('abort', abort, { once: true });
    xhr.send(data);
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RETRIES = 5;

export interface DriveFile {
  id: string;
  link: string;
}

export async function uploadToDrive(
  file: { blob: Blob; name: string; mimeType: string },
  onProgress: (ratio: number) => void,
  signal?: AbortSignal,
): Promise<DriveFile> {
  const folder = await deliveryFolder();
  signal?.throwIfAborted();
  const mimeType = file.mimeType.split(';')[0];
  const size = file.blob.size;
  const start = await call(`${UPLOAD}?uploadType=resumable&fields=id,webViewLink`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify({ name: file.name, mimeType, parents: [folder] }),
  });
  const session = start.headers.get('Location');
  if (!session) throw new DriveError('refused', 'Google Drive ไม่ตอบกลับตามปกติ ลองใหม่อีกครั้งครับ');

  let sent = 0;
  let failures = 0;
  let unsure = false;
  for (;;) {
    signal?.throwIfAborted();
    try {
      // After a break in the connection, ask how much arrived instead of starting over.
      const from = sent;
      const res = unsure
        ? await put(session, null, `bytes */${size}`, () => undefined, signal)
        : await put(
            session,
            file.blob.slice(from),
            `bytes ${from}-${size - 1}/${size}`,
            (n) => onProgress(Math.min(0.99, (from + n) / size)),
            signal,
          );
      if (res.status === 200 || res.status === 201) {
        const done = JSON.parse(res.body) as { id: string; webViewLink?: string };
        onProgress(1);
        return { id: done.id, link: done.webViewLink ?? `https://drive.google.com/file/d/${done.id}/view` };
      }
      if (res.status === 308) {
        const arrived = res.range ? Number(res.range.split('-')[1]) + 1 : 0;
        if (arrived > sent) failures = 0;
        sent = arrived;
        unsure = false;
        continue;
      }
      if (res.status < 500 && res.status !== 429) {
        if (/storageQuotaExceeded/.test(res.body)) throw new DriveError('full', 'พื้นที่ Google Drive เต็มแล้ว ลบไฟล์เก่าออกก่อนนะครับ');
        throw new DriveError('refused', `Google Drive ไม่รับไฟล์ (${res.status}) ลองใหม่อีกครั้งครับ`);
      }
    } catch (err) {
      if (!(err instanceof DriveError) || err.reason !== 'network') throw err;
    }
    if (++failures > RETRIES) throw noNetwork();
    unsure = true;
    await wait(Math.min(16_000, 1000 * 2 ** (failures - 1)));
  }
}
