import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { DASHBOARD_SESSION_COOKIE, dashboardSessionToken, isAutoLoginEnabled } from '@/lib/dashboard-auth';

/**
 * Dashboard guard (Next 16: this file convention replaced middleware.ts).
 * Env is read at request time; no shared mutable state.
 * - Basic auth always works (useful for API clients and as a fallback).
 * - When DASHBOARD_AUTO_LOGIN=true, a valid session cookie is accepted and
 *   unauthenticated visits are bounced through /api/dashboard/login to get one.
 * - If DASHBOARD_USER / DASHBOARD_PASSWORD are unset, access is allowed (local dev).
 */
export async function proxy(request: NextRequest) {
  const user = process.env.DASHBOARD_USER;
  const pass = process.env.DASHBOARD_PASSWORD;

  if (user && pass) {
    const auth = request.headers.get('authorization');
    const expected = 'Basic ' + btoa(`${user}:${pass}`);
    if (auth !== expected && !(await hasSession(request))) {
      if (isAutoLoginEnabled()) {
        const requested = request.nextUrl.pathname + request.nextUrl.search;
        const login = new URL('/api/dashboard/login', request.url);
        const safe = requested.startsWith('/dashboard') || requested.startsWith('/studio')
          ? requested
          : '/dashboard';
        login.searchParams.set('next', safe);
        return NextResponse.redirect(login);
      }
      return new NextResponse('Authentication required', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Basic realm="Agile Post Agent Dashboard"' },
      });
    }
  }

  return NextResponse.next();
}

async function hasSession(request: NextRequest): Promise<boolean> {
  const value = request.cookies.get(DASHBOARD_SESSION_COOKIE)?.value;
  return !!value && value === await dashboardSessionToken();
}

export const config = {
  matcher: ['/dashboard/:path*', '/studio/:path*'],
};
