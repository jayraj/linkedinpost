import { NextRequest, NextResponse } from 'next/server';
import { getDraft } from '@/lib/db';
import { baseUrl } from '@/lib/env';
import { applyRevision } from '@/lib/revision';
import { verifyActionToken } from '@/lib/tokens';

/**
 * One-tap topic swap from the weekly email: `/api/pick?token=…&n=2`.
 * n indexes the scouted candidates; the rewrite + email live in applyRevision.
 */
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token');
  const n = parseInt(req.nextUrl.searchParams.get('n') || '2', 10);
  if (!token) return NextResponse.json({ error: 'Missing token' }, { status: 400 });
  if (!Number.isFinite(n) || n < 1) {
    return NextResponse.json({ error: 'n must be a positive integer' }, { status: 400 });
  }

  try {
    const { did } = await verifyActionToken(token, 'feedback');
    const draft = await getDraft(did);
    if (!draft) return NextResponse.json({ error: 'Draft not found' }, { status: 404 });
    if (n > draft.topics.length) {
      return NextResponse.json({ error: `This draft only has ${draft.topics.length} candidate(s)` }, { status: 400 });
    }

    const result = await applyRevision(did, `User wants topic #${n}`, 'retopic');
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 409 });
    return NextResponse.redirect(new URL('/thanks?swapped=1', baseUrl()));
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 403 });
  }
}
