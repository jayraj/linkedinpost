import Link from 'next/link';
import { getDraft } from '@/lib/db';
import { isDryRun } from '@/lib/env';
import { verifyActionToken } from '@/lib/tokens';
import { ConfirmApprove } from './confirm-button';

export const metadata = { title: 'Confirm approval · The AI Delivery Signal' };
export const instant = false;

export default async function ApprovePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-zinc-50 px-5 py-10 text-zinc-900 dark:bg-black dark:text-zinc-100">
      <div className="mx-auto max-w-2xl">{children}</div>
    </main>
  );

  if (!token) {
    return shell(
      <>
        <h1 className="text-2xl font-bold">Approval link needed</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">Open the button in your latest draft email.</p>
      </>,
    );
  }

  let did: string;
  try {
    ({ did } = await verifyActionToken(token, 'approve'));
  } catch {
    return shell(
      <>
        <h1 className="text-2xl font-bold">This link no longer works</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          It may have expired or been replaced by a newer draft email.
        </p>
      </>,
    );
  }

  const draft = await getDraft(did);
  if (!draft) {
    return shell(
      <>
        <h1 className="text-2xl font-bold">Draft not found</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">This draft no longer exists.</p>
      </>,
    );
  }

  const topic = draft.topics.find((t) => t.title === draft.chosen_topic) ?? draft.topics[0];
  const dryRun = isDryRun();

  if (draft.status !== 'pending') {
    return shell(
      <>
        <h1 className="text-2xl font-bold">Nothing to approve</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          This draft is <strong>{draft.status}</strong>. {draft.status === 'declined' ? 'You declined it, so it will not be posted.' : ''}
        </p>
        <Link href={`/studio/${draft.id}`} className="mt-4 inline-block text-sm text-blue-600 underline">
          Open the review page
        </Link>
      </>,
    );
  }

  return shell(
    <>
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Final confirmation</p>
      <h1 className="mt-2 text-2xl font-bold">Approve &amp; post this draft?</h1>
      <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
        Week of {draft.week_of} · {topic?.source || 'source'} {topic?.publishedAt ? `· ${topic.publishedAt}` : ''}
      </p>

      {dryRun ? (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          DRY RUN — approving only simulates posting. Nothing goes to LinkedIn.
        </div>
      ) : (
        <div className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">
          LIVE — approving publishes this text to your LinkedIn feed.
        </div>
      )}

      <article className="mt-6 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">{draft.chosen_topic}</h2>
        <div className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-zinc-800 dark:text-zinc-200">
          {draft.content}
        </div>
      </article>

      <ConfirmApprove token={token} dryRun={dryRun} />

      <p className="mt-4 text-sm">
        <Link href={`/studio/${draft.id}`} className="text-blue-600 underline">
          Edit or give feedback instead
        </Link>
      </p>
    </>,
  );
}
