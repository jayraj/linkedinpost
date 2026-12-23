'use server';

import { revalidatePath } from 'next/cache';
import { approveAndPost } from '@/lib/approve';
import { isDashboardAuthorized } from '@/lib/studio-auth';

export interface ActionResult {
  ok: boolean;
  error?: string;
}

/**
 * Dashboard "Approve & post" / "Retry post". Posts to /dashboard, so it is already
 * behind the proxy basic-auth; re-checked here per Server Function security guidance.
 */
export async function approveAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  if (!(await isDashboardAuthorized())) return { ok: false, error: 'Unauthorized' };

  const id = String(formData.get('id') ?? '');
  if (!id) return { ok: false, error: 'Missing draft id' };

  try {
    const result = await approveAndPost(id, { allowRetry: true });
    revalidatePath('/dashboard');
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  } catch (e) {
    // Post attempt failed (already logged + alert email sent); status is left at
    // 'approved' so a Retry button appears after the refresh below.
    revalidatePath('/dashboard');
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
