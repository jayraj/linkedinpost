'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { confirmApproveAction, type ApproveState } from './actions';

export function ConfirmApprove({ token, dryRun }: { token: string; dryRun: boolean }) {
  const [state, formAction, pending] = useActionState<ApproveState | null, FormData>(confirmApproveAction, null);

  if (state?.ok) {
    return (
      <div className="mt-6 rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-900">
        <h2 className="text-base font-semibold">
          {state.dryRun ? '🧪 Dry run complete — nothing was published' : '✅ Your post is live on LinkedIn'}
        </h2>
        <p className="mt-2 text-sm">
          {state.dryRun
            ? 'DRY_RUN is on: the draft was marked posted without calling LinkedIn.'
            : 'The draft was published to your LinkedIn feed and a confirmation email is on its way.'}
        </p>
        <Link href="/dashboard" className="mt-4 inline-block text-sm font-medium underline">
          Open the dashboard
        </Link>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      className="mt-6"
      onSubmit={(e) => {
        const warn = dryRun
          ? 'Simulate posting this draft?\n\nDRY_RUN is on — nothing will go to LinkedIn.'
          : 'Post this draft to LinkedIn FOR REAL?\n\nThis cannot be undone.';
        if (!confirm(warn)) e.preventDefault();
      }}
    >
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
      >
        {pending ? 'Posting…' : dryRun ? '🧪 Simulate approve & post' : '✅ Approve & post to LinkedIn'}
      </button>
      {state && !state.ok ? <p className="mt-3 text-sm text-red-600">{state.error}</p> : null}
    </form>
  );
}
