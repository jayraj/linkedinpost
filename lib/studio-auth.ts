import { cookies, headers } from 'next/headers';
import { DASHBOARD_SESSION_COOKIE, dashboardSessionToken } from './dashboard-auth';
import { verifyActionToken } from './tokens';

/** Mirrors proxy.ts: allowed when creds are unset (local), else Basic auth or session cookie. */
export async function isDashboardAuthorized(): Promise<boolean> {
  const user = process.env.DASHBOARD_USER;
  const pass = process.env.DASHBOARD_PASSWORD;
  if (!user || !pass) return true;
  const h = await headers();
  if (h.get('authorization') === 'Basic ' + btoa(`${user}:${pass}`)) return true;
  const cookie = (await cookies()).get(DASHBOARD_SESSION_COOKIE)?.value;
  return !!cookie && cookie === (await dashboardSessionToken());
}

/** A signed feedback/revise token only ever authorizes its own draft. */
export async function verifyStudioToken(draftId: string, token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    const { did } = await verifyActionToken(token, 'feedback');
    if (did === draftId) return true;
  } catch {
    // fall through to revise tokens
  }
  try {
    const { did } = await verifyActionToken(token, 'revise');
    return did === draftId;
  } catch {
    return false;
  }
}

/** Review studio access: dashboard login OR a valid signed link for this draft. */
export async function authorizeStudio(draftId: string, token?: string): Promise<boolean> {
  if (await isDashboardAuthorized()) return true;
  return verifyStudioToken(draftId, token);
}
