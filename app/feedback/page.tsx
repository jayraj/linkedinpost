import { getDraft, listDraftVersions } from '@/lib/db';
import { isDryRun } from '@/lib/env';
import { postIssues } from '@/lib/quality';
import { verifyActionToken } from '@/lib/tokens';
import { Studio } from '../studio/studio';

export const metadata = { title: 'Review your draft · The AI Delivery Signal' };
export const instant = false;

async function verifyFeedbackToken(token: string): Promise<string | null> {
  for (const act of ['revise', 'feedback'] as const) {
    try {
      const { did } = await verifyActionToken(token, act);
      return did;
    } catch {
      // try the other token action
    }
  }
  return null;
}

export default async function FeedbackPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string; n?: string }>;
}) {
  const { token, n } = await searchParams;

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-zinc-50 px-5 py-10 text-zinc-900 dark:bg-black dark:text-zinc-100">
      <div className="mx-auto max-w-2xl">{children}</div>
    </main>
  );

  if (!token) {
    return shell(
      <>
        <h1 className="text-2xl font-bold">Review link needed</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          Open the “Give feedback / pick another topic” button in your latest draft email — the link
          carries a signed token that authorizes changes to that draft.
        </p>
      </>,
    );
  }

  const did = await verifyFeedbackToken(token);
  if (!did) {
    return shell(
      <>
        <h1 className="text-2xl font-bold">This link no longer works</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">
          It may have expired (links are good for 7 days) or been replaced by a newer draft email.
          The next Monday cycle will send a fresh one.
        </p>
      </>,
    );
  }

  const draft = await getDraft(did);
  if (!draft) {
    return shell(
      <>
        <h1 className="text-2xl font-bold">Draft not found</h1>
        <p className="mt-3 text-zinc-600 dark:text-zinc-400">This draft no longer exists in the database.</p>
      </>,
    );
  }

  const [versions] = await Promise.all([listDraftVersions(did)]);
  const topic = draft.topics.find((t) => t.title === draft.chosen_topic) ?? draft.topics[0] ?? {
    title: draft.chosen_topic,
    why: '',
    source: '',
    sourceUrl: '',
  };
  const issues = postIssues(draft.content, topic);

  return (
    <Studio
      key={draft.id}
      initialDraft={draft}
      initialVersions={versions}
      initialIssues={issues}
      token={token}
      dryRun={isDryRun()}
      initialPanel={n ? 'topics' : undefined}
    />
  );
}
