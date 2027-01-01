import { NextResponse, type NextRequest } from 'next/server';
import { KEY_COOKIE, askGoogle, cookieOptions, driveClient, isSameOrigin, unseal } from '@/lib/drive-auth';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export function GET(req: NextRequest) {
  const client = driveClient();
  const sealed = req.cookies.get(KEY_COOKIE)?.value;
  return json({ configured: client !== null, connected: Boolean(client && sealed && unseal(sealed, client.secret)) });
}

/** A short-lived token, so the phone can upload straight to Google. */
export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const client = driveClient();
  const sealed = req.cookies.get(KEY_COOKIE)?.value;
  const key = client && sealed ? unseal(sealed, client.secret) : null;
  if (!client || !key) return json({ error: 'not-connected' }, 401);
  let tokens;
  try {
    tokens = await askGoogle({
      grant_type: 'refresh_token',
      refresh_token: key,
      client_id: client.id,
      client_secret: client.secret,
    });
  } catch {
    return json({ error: 'unreachable' }, 502);
  }
  if (tokens.error === 'invalid_grant') {
    // Access was withdrawn in the Google account, or has expired.
    const res = json({ error: 'not-connected' }, 401);
    res.cookies.set(KEY_COOKIE, '', cookieOptions(req, 0));
    return res;
  }
  if (!tokens.access_token) return json({ error: 'unreachable' }, 502);
  return json({ token: tokens.access_token, expiresInSec: tokens.expires_in ?? 3600 });
}

/** Signs out on this device and withdraws the access at Google. */
export async function DELETE(req: NextRequest) {
  if (!isSameOrigin(req)) return json({ error: 'forbidden' }, 403);
  const client = driveClient();
  const sealed = req.cookies.get(KEY_COOKIE)?.value;
  const key = client && sealed ? unseal(sealed, client.secret) : null;
  if (key) {
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: key }) }).catch(
      () => undefined,
    );
  }
  const res = json({ connected: false });
  res.cookies.set(KEY_COOKIE, '', cookieOptions(req, 0));
  return res;
}
