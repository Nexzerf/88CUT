import { NextResponse, type NextRequest } from 'next/server';
import {
  DRIVE_SCOPE,
  KEY_COOKIE,
  LOGIN_COOKIE,
  askGoogle,
  cookieOptions,
  driveClient,
  originOf,
  seal,
  unseal,
} from '@/lib/drive-auth';

export const dynamic = 'force-dynamic';

type Outcome = 'connected' | 'cancelled' | 'no-permission' | 'failed';

const TEXT: Record<Outcome, [string, string]> = {
  connected: ['เชื่อม Google Drive แล้ว', 'กลับไปที่ 88CUT ได้เลย'],
  cancelled: ['ยังไม่ได้เชื่อม', 'ปิดหน้านี้ แล้วกดเชื่อมใหม่ได้ทุกเมื่อ'],
  'no-permission': ['ยังไม่ได้ติ๊กอนุญาต', 'กดเชื่อมใหม่ แล้วติ๊กช่อง Google Drive ให้ด้วยครับ'],
  failed: ['เชื่อมไม่สำเร็จ', 'ปิดหน้านี้ แล้วลองกดเชื่อมใหม่อีกครั้ง'],
};

/** The app is cut off from this window for security, so it hears the result by broadcast. */
function page(outcome: Outcome): NextResponse {
  const [title, text] = TEXT[outcome];
  return new NextResponse(
    `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;text-align:center;font:17px/1.5 -apple-system,"SF Pro Text","IBM Plex Sans Thai","Noto Sans Thai",sans-serif;background:#f5f5f7;color:#1d1d1f}
h1{font-size:24px;margin:0 0 6px}p{margin:0 0 22px;color:#6e6e73}button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:11px 26px;background:#0071e3;color:#fff}
@media(prefers-color-scheme:dark){body{background:#000;color:#f5f5f7}p{color:#98989d}}</style>
<main><h1>${title}</h1><p>${text}</p><button onclick="window.close()">ปิดหน้านี้</button></main>
<script>new BroadcastChannel('88cut-drive').postMessage('${outcome}');${outcome === 'connected' ? 'setTimeout(function(){window.close()},700);' : ''}</script></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } },
  );
}

export async function GET(req: NextRequest) {
  const client = driveClient();
  const q = req.nextUrl.searchParams;
  const sealed = req.cookies.get(LOGIN_COOKIE)?.value;
  const finish = (outcome: Outcome) => {
    const res = page(outcome);
    res.cookies.set(LOGIN_COOKIE, '', cookieOptions(req, 0));
    return res;
  };
  if (!client) return finish('failed');
  if (q.get('error')) return finish(q.get('error') === 'access_denied' ? 'cancelled' : 'failed');
  const login = JSON.parse((sealed && unseal(sealed, client.secret)) || 'null') as { state: string; verifier: string } | null;
  const code = q.get('code');
  if (!login || !code || q.get('state') !== login.state) return finish('failed');

  try {
    const tokens = await askGoogle({
      grant_type: 'authorization_code',
      code,
      code_verifier: login.verifier,
      client_id: client.id,
      client_secret: client.secret,
      redirect_uri: `${originOf(req)}/drive/callback`,
    });
    if (!tokens.refresh_token) {
      console.error('[88CUT] Google sign-in failed:', tokens.error ?? 'no refresh token');
      return finish('failed');
    }
    if (!tokens.scope?.split(' ').includes(DRIVE_SCOPE)) return finish('no-permission');
    const res = finish('connected');
    res.cookies.set(KEY_COOKIE, seal(tokens.refresh_token, client.secret), cookieOptions(req, 400 * 86400));
    return res;
  } catch (err) {
    console.error('[88CUT] Google sign-in failed:', err instanceof Error ? err.message : err);
    return finish('failed');
  }
}
