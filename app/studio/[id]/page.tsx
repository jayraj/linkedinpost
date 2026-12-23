import Link from 'next/link';
import { getDraft, listDraftVersions } from '@/lib/db';
import { isDryRun } from '@/lib/env';
import { postIssues } from '@/lib/quality';
import { isDashboardAuthorized } from '@/lib/studio-auth';
import { Studio } from '../studio';

export const instant = false;

export default async function StudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  if (!(await isDashboardAuthorized())) {
    return (
      <main className="min-h-screen bg-zinc-50 px-5 py-10 text-zinc-900">
        <div className="mx-auto max-w-xl">
          <h1 className="text-2xl font-bold">Sign in required</h1>
          <p className="mt-3 text-zinc-600">
            Open this draft from the dashboard, or use the signed review link in your draft email.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block text-blue-600 underline">
            Go to dashboard
          </Link>
        </div>
      </main>
    );
  }

  const draft = await getDraft(id);
  if (!draft) {
    return (
      <main className="min-h-screen bg-zinc-50 px-5 py-10 text-zinc-900">
        <div className="mx-auto max-w-xl">
          <h1 className="text-2xl font-bold">Draft not found</h1>
          <Link href="/dashboard" className="mt-4 inline-block text-blue-600 underline">
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  const [versions] = await Promise.all([listDraftVersions(id)]);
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
      dryRun={isDryRun()}
    />
  );
}
