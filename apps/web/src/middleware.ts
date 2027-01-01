import { NextResponse } from 'next/server';

/**
 * The API routes drive local files, the render queue and API keys of the desktop
 * app, and have no login. The public website does everything in the browser, so
 * there they are switched off.
 */
export function middleware() {
  if (process.env.VERCEL) {
    return NextResponse.json({ error: 'Not available on the web version' }, { status: 404 });
  }
  return NextResponse.next();
}

export const config = { matcher: '/api/:path*' };
