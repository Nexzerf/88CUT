import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';

/**
 * Google sign-in for "send to Drive". The long-lived key never reaches page scripts:
 * it sits encrypted in an httpOnly cookie on the user's own device, and nothing is
 * stored on the server.
 */

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const KEY_COOKIE = '88cut_drive';
export const LOGIN_COOKIE = '88cut_drive_login';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export function driveClient(): { id: string; secret: string } | null {
  const id = process.env.GOOGLE_CLIENT_ID?.trim();
  const secret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  return id && secret ? { id, secret } : null;
}

export function originOf(req: NextRequest): string {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? req.nextUrl.host;
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0] ?? req.nextUrl.protocol.replace(':', '');
  return `${proto}://${host}`;
}

/** Only our own pages may ask for a token or sign out. */
export function isSameOrigin(req: NextRequest): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  return req.headers.get('origin') === originOf(req);
}

export function cookieOptions(req: NextRequest, maxAge: number) {
  return {
    httpOnly: true,
    secure: originOf(req).startsWith('https:'),
    sameSite: 'lax' as const,
    path: '/drive',
    maxAge,
  };
}

const keyFrom = (secret: string) => createHash('sha256').update(`88cut-drive:${secret}`).digest();

export function seal(text: string, secret: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

export function unseal(sealed: string, secret: string): string | null {
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const d = createDecipheriv('aes-256-gcm', keyFrom(secret), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export interface GoogleTokens {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
}

export async function askGoogle(body: Record<string, string>): Promise<GoogleTokens> {
  const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams(body), cache: 'no-store' });
  return (await res.json().catch(() => ({ error: `http_${res.status}` }))) as GoogleTokens;
}
