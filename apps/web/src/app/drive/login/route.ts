import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { DRIVE_SCOPE, LOGIN_COOKIE, cookieOptions, driveClient, originOf, seal } from '@/lib/drive-auth';

export const dynamic = 'force-dynamic';

/** Sends the sign-in window to Google. */
export function GET(req: NextRequest) {
  const client = driveClient();
  if (!client) return new NextResponse('Google Drive is not set up', { status: 503 });
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: `${originOf(req)}/drive/callback`,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    // Google only hands out the long-lived key together with a consent screen.
    prompt: 'consent select_account',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  }).toString();
  const res = NextResponse.redirect(url);
  res.cookies.set(LOGIN_COOKIE, seal(JSON.stringify({ state, verifier }), client.secret), cookieOptions(req, 600));
  return res;
}
