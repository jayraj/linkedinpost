import { NextRequest, NextResponse } from 'next/server';

/**
 * Legacy approve endpoint. Email approve links now open /approve, a confirmation
 * page that only posts on an explicit POST. Keep this route as a redirect so old
 * emails (and anything else pointing here) cannot mutate a draft on GET.
 */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token');
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  const target = new URL('/approve', req.nextUrl.origin);
  target.searchParams.set('token', token);
  return NextResponse.redirect(target);
}
