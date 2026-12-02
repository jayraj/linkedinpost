/** Shared dashboard session helpers (pure functions — safe to use in proxy). */

export const DASHBOARD_SESSION_COOKIE = 'dashboard_session';
const SESSION_MESSAGE = 'agile-post-agent-dashboard';

/** Auto-login is opt-in: enable it when the dashboard is single-user. */
export function isAutoLoginEnabled(): boolean {
  return process.env.DASHBOARD_AUTO_LOGIN === 'true';
}

/** Stable HMAC derived from the dashboard password (rotating it invalidates old cookies). */
export async function dashboardSessionToken(): Promise<string> {
  const secret = process.env.DASHBOARD_PASSWORD;
  if (!secret) throw new Error('DASHBOARD_PASSWORD is not set');
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(SESSION_MESSAGE));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  };
}
