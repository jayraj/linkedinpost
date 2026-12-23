import Link from 'next/link';

export const instant = false;

export default async function ThanksPage({
  searchParams,
}: {
  searchParams: Promise<{ swapped?: string; status?: string }>;
}) {
  const { swapped } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-5 py-10 text-zinc-900">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold">{swapped ? 'Topic updated' : 'Recorded'}</h1>
        <p className="mt-2 text-sm text-zinc-600">
          {swapped
            ? 'The new draft is on its way to your inbox — review and approve it there, or open the dashboard.'
            : 'Your action was recorded. Check your email for confirmation.'}
        </p>
        <div className="mt-4 flex gap-3 text-sm">
          <Link href="/dashboard" className="rounded-lg bg-zinc-900 px-4 py-2 font-medium text-white">
            Open dashboard
          </Link>
        </div>
      </div>
    </main>
  );
}
