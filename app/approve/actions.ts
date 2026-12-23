'use server';

import { revalidatePath } from 'next/cache';
import { approveAndPost } from '@/lib/approve';
import { verifyActionToken } from '@/lib/tokens';

export interface ApproveState {
  ok: boolean;
  error?: string;
  dryRun?: boolean;
}

/** Explicit POST confirmation for an email approve link (never mutate on GET). */
export async function confirmApproveAction(_prev: ApproveState | null, formData: FormData): Promise<ApproveState> {
  const token = String(formData.get('token') ?? '');
  if (!token) return { ok: false, error: 'Missing token' };

  try {
    const { did } = await verifyActionToken(token, 'approve');
    const result = await approveAndPost(did, { allowRetry: false });
    revalidatePath('/dashboard');
    if (!result.ok) return { ok: false, error: result.error ?? 'Could not approve this draft' };
    return { ok: true, dryRun: result.dryRun };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
