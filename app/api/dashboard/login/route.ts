import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { DASHBOARD_SESSION_COOKIE, dashboardSessionToken, sessionCookieOptions } from '@/lib/dashboard-auth';

/**
 * Mint a dashboard session cookie and bounce back to /dashboard.
 * Only reachable through proxy redirects when DASHBOARD_AUTO_LOGIN=true; the
 * dashboard is treated as single-user in that mode.
 */
export async function GET(req: NextRequest) {
  const user = process.env.DASHBOARD_USER;
  const pass = process.env.DASHBOARD_PASSWORD;
  if (!user || !pass) return NextResponse.redirect(new URL('/dashboard', req.url));

  const requested = req.nextUrl.searchParams.get('next') ?? '/dashboard';
  const safe = requested.startsWith('/dashboard') || requested.startsWith('/studio');
  const next = safe && !requested.startsWith('//') ? requested : '/dashboard';

  const store = await cookies();
  store.set(DASHBOARD_SESSION_COOKIE, await dashboardSessionToken(), sessionCookieOptions());

  return NextResponse.redirect(new URL(next, req.url));
}
