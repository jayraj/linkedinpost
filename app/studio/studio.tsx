'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { Draft, DraftVersion, Topic } from '@/lib/db';
import {
  studioApprove,
  studioDecline,
  studioPickTopic,
  studioRefreshTopics,
  studioRevise,
  studioSaveEdit,
  studioUseTopic,
  type StudioResult,
} from './actions';

interface Props {
  initialDraft: Draft;
  initialVersions: DraftVersion[];
  initialIssues: string[];
  token?: string;
  dryRun: boolean;
  initialPanel?: 'none' | 'rewrite' | 'topics' | 'decline';
}

const GOAL_CHIPS = [
  'Shorter — aim for about 140 words',
  'Longer — up to about 240 words',
  'Stronger, more concrete hook',
  'More contrarian — take a clearer position',
  'Bring in a real delivery story from my experience',
  'More practical — end with one concrete action',
  'Simpler language, less jargon',
  'Change the ending — sharper question',
  'Stronger ROI / delivery consequence',
];

const PROBLEM_CHIPS = [
  'Too generic — could have been written about any company',
  'Sounds AI-written / too polished',
  'Not credible enough',
  'Wrong angle — misses the real issue',
  'Weak hook',
  'Repetitive with my recent posts',
];

const DECLINE_REASONS = [
  'Not relevant this week',
  'Weak or unverifiable source',
  'Too promotional / hype',
  'Not my voice',
  'Covered something like this already',
  'I have something else to post',
];

const STATUS_BADGE: Record<Draft['status'], string> = {
  pending: 'bg-amber-100 text-amber-800 border-amber-300',
  approved: 'bg-blue-100 text-blue-800 border-blue-300',
  posted: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  expired: 'bg-zinc-100 text-zinc-600 border-zinc-300',
  failed: 'bg-red-100 text-red-800 border-red-300',
  declined: 'bg-zinc-200 text-zinc-700 border-zinc-400',
};

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
function fmtDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function topicFor(draft: Draft): Topic {
  return (
    draft.topics.find((t) => t.title === draft.chosen_topic) ??
    draft.topics[0] ?? { title: draft.chosen_topic, why: '', source: '', sourceUrl: '' }
  );
}

function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function Studio({ initialDraft, initialVersions, initialIssues, token, dryRun, initialPanel }: Props) {
  const [draft, setDraft] = useState<Draft>(initialDraft);
  const [versions, setVersions] = useState<DraftVersion[]>(initialVersions);
  const [issues, setIssues] = useState<string[]>(initialIssues);
  const [tab, setTab] = useState<'preview' | 'edit'>('preview');
  const [editText, setEditText] = useState(initialDraft.content);
  const [panel, setPanel] = useState<'none' | 'rewrite' | 'topics' | 'decline'>(initialPanel ?? 'none');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showFull, setShowFull] = useState(false);

  // Rewrite controls
  const [goals, setGoals] = useState<string[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [keepPhrases, setKeepPhrases] = useState<string[]>([]);
  const [remember, setRemember] = useState(false);
  const [pinCandidate, setPinCandidate] = useState<string | null>(null);

  // Another-topic controls
  const [direction, setDirection] = useState('');
  const [freshTopics, setFreshTopics] = useState<Topic[] | null>(null);

  // Decline controls
  const [declineReason, setDeclineReason] = useState(DECLINE_REASONS[0]);
  const [declineRemember, setDeclineRemember] = useState(false);

  const closed = draft.status === 'posted' || draft.status === 'declined' || draft.status === 'expired';
  const topic = topicFor(draft);
  const id = draft.id;

  function applyResult(res: StudioResult, successNotice?: string) {
    if (!res.ok) {
      setError(res.error ?? 'Something went wrong');
      return false;
    }
    if (res.draft) {
      setDraft(res.draft);
      setEditText(res.draft.content);
    }
    if (res.versions) setVersions(res.versions);
    if (res.issues) setIssues(res.issues);
    setError(null);
    if (successNotice) setNotice(successNotice);
    return true;
  }

  async function run(label: string, fn: () => Promise<StudioResult>, successNotice?: string) {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      const res = await fn();
      return applyResult(res, successNotice);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function onApprove() {
    const warn = dryRun
      ? 'Simulate posting this draft?\n\nDRY_RUN is on — nothing will go to LinkedIn.'
      : 'Post this draft to LinkedIn FOR REAL?\n\nThis cannot be undone.';
    if (!confirm(warn)) return;
    const ok = await run(
      'approve',
      () => studioApprove({ id, token }),
      dryRun ? 'Dry run complete — nothing was published.' : 'Posted to LinkedIn.',
    );
    if (ok) setPanel('none');
  }

  async function onSaveEdit() {
    const ok = await run('save', () => studioSaveEdit({ id, token, content: editText }), 'Edits saved.');
    if (ok) setTab('preview');
  }

  async function onRevise() {
    const parts = [
      ...goals,
      ...problems.map((p) => `Fix: ${p}`),
      notes.trim(),
    ].filter(Boolean);
    if (!parts.length) {
      setError('Pick a quick fix or describe what to change.');
      return;
    }
    const combined = parts.join('. ');
    const ok = await run(
      'rewrite',
      () =>
        studioRevise({
          id,
          token,
          mode: 'revise',
          notes: combined,
          keepPhrases,
          remember,
        }),
      'Rewritten. Compare the new version below, then approve or ask for another pass.',
    );
    if (ok) {
      setPanel('none');
      setGoals([]);
      setProblems([]);
      setNotes('');
      setKeepPhrases([]);
      setRemember(false);
      setPinCandidate(null);
      setShowFull(false);
    }
  }

  async function onPickTopic(n: number) {
    const ok = await run(
      `pick-${n}`,
      () => studioPickTopic({ id, token, n }),
      'New draft written for the chosen topic.',
    );
    if (ok) {
      setPanel('none');
      setFreshTopics(null);
      setShowFull(false);
    }
  }

  async function onUseTopic(t: Topic) {
    const ok = await run(
      `use-${t.title}`,
      () => studioUseTopic({ id, token, topic: t }),
      'New draft written for the chosen topic.',
    );
    if (ok) {
      setPanel('none');
      setFreshTopics(null);
      setShowFull(false);
    }
  }

  async function onRefreshTopics() {
    setBusy('scout');
    setError(null);
    setNotice(null);
    try {
      const res = await studioRefreshTopics({ id, token, direction: direction.trim() || undefined });
      if (!res.ok) setError(res.error ?? 'Could not fetch fresh topics');
      else setFreshTopics(res.topics ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function onDecline() {
    if (!confirm('Decline this draft?\n\nNothing will be posted, reminders stop, and it moves to your archive.')) return;
    const ok = await run(
      'decline',
      () => studioDecline({ id, token, reason: declineReason, remember: declineRemember }),
      'Draft declined. Nothing was posted.',
    );
    if (ok) setPanel('none');
  }

  async function onRevert(v: DraftVersion) {
    if (!confirm(`Restore version ${v.version}? This saves it as the current draft text.`)) return;
    await run(
      'revert',
      () => studioSaveEdit({ id, token, content: v.content, label: `revert-v${v.version}` }),
      `Restored version ${v.version}.`,
    );
  }

  function captureSelection() {
    const sel = window.getSelection()?.toString().replace(/\s+/g, ' ').trim() ?? '';
    if (sel.length < 15 || sel.length > 320) {
      setPinCandidate(null);
      return;
    }
    const normalizedContent = draft.content.replace(/\s+/g, ' ');
    if (normalizedContent.includes(sel) && !keepPhrases.includes(sel)) setPinCandidate(sel);
    else setPinCandidate(null);
  }

  function toggle(list: string[], setList: (v: string[]) => void, value: string) {
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  }

  const words = countWords(draft.content);
  const shownText =
    !showFull && draft.content.length > 230 ? draft.content.slice(0, 230).replace(/\s+\S*$/, '') : draft.content;

  return (
    <main className="min-h-screen bg-zinc-50 px-4 py-8 font-sans text-zinc-900 dark:bg-black dark:text-zinc-100 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/dashboard" className="text-sm text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
            ← Dashboard
          </Link>
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-400">Review Studio</span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className={'rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ' + STATUS_BADGE[draft.status]}>
            {draft.status}
          </span>
          <h1 className="text-xl font-bold sm:text-2xl">{draft.chosen_topic}</h1>
        </div>
        <p className="mt-1 text-xs text-zinc-500">
          Week of {fmtDate(draft.week_of)} · updated {fmtDateTime(draft.updated_at)} · {words} words
        </p>

        {dryRun ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            DRY RUN — approving only simulates posting; nothing goes to LinkedIn.
          </div>
        ) : (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            LIVE — approving posts this text to LinkedIn.
          </div>
        )}

        {error ? (
          <div className="mt-4 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">
            {notice}
          </div>
        ) : null}
        {draft.status === 'posted' ? (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            This draft is already live on LinkedIn. Revisions are closed.
          </div>
        ) : null}
        {draft.status === 'declined' ? (
          <div className="mt-4 rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
            Declined — archived. Nothing will be posted and reminders for this draft have stopped.
          </div>
        ) : null}
        {draft.status === 'expired' ? (
          <div className="mt-4 rounded-lg border border-zinc-300 bg-white px-4 py-3 text-sm text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300">
            Expired before approval — nothing was posted.
          </div>
        ) : null}

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* Left column: post + actions + panels */}
          <div className="flex flex-col gap-5">
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-zinc-200 p-0.5 text-sm dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setTab('preview')}
                    className={
                      'rounded-md px-3 py-1 font-medium ' +
                      (tab === 'preview' ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-400')
                    }
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditText(draft.content);
                      setTab('edit');
                    }}
                    disabled={closed}
                    className={
                      'rounded-md px-3 py-1 font-medium disabled:opacity-40 ' +
                      (tab === 'edit' ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-600 dark:text-zinc-400')
                    }
                  >
                    Edit
                  </button>
                </div>
                <span className="text-xs text-zinc-500">LinkedIn-style preview</span>
              </div>

              {tab === 'preview' ? (
                <div className="mt-4">
                  <div
                    onMouseUp={captureSelection}
                    onTouchEnd={captureSelection}
                    className="whitespace-pre-wrap text-[15px] leading-relaxed text-zinc-800 dark:text-zinc-200"
                  >
                    {shownText}
                    {!showFull && draft.content.length > 230 ? (
                      <>
                        {' … '}
                        <button
                          type="button"
                          onClick={() => setShowFull(true)}
                          className="text-zinc-500 hover:underline"
                        >
                          see more
                        </button>
                      </>
                    ) : null}
                  </div>
                  {keepPhrases.length ? (
                    <div className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                      <p className="font-semibold text-zinc-600 dark:text-zinc-300">Pinned to keep on rewrite:</p>
                      <ul className="mt-1 space-y-1">
                        {keepPhrases.map((p) => (
                          <li key={p} className="flex items-start justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                            <span>“{p}”</span>
                            <button
                              type="button"
                              onClick={() => setKeepPhrases(keepPhrases.filter((x) => x !== p))}
                              className="shrink-0 text-red-600 hover:underline"
                            >
                              remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {!closed && tab === 'preview' && pinCandidate ? (
                    <button
                      type="button"
                      onClick={() => {
                        setKeepPhrases([...keepPhrases, pinCandidate]);
                        setPinCandidate(null);
                        setPanel('rewrite');
                      }}
                      className="mt-3 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
                    >
                      📌 Pin selected text to keep on rewrite
                    </button>
                  ) : null}
                  {!closed && tab === 'preview' ? (
                    <p className="mt-3 text-xs text-zinc-400">Tip: select any sentence above to pin it before a rewrite.</p>
                  ) : null}
                </div>
              ) : (
                <div className="mt-4">
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={14}
                    className="w-full rounded-lg border border-zinc-300 bg-white p-3 text-[15px] leading-relaxed text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    aria-label="Edit post text"
                  />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-zinc-500">{countWords(editText)} words</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditText(draft.content);
                          setTab('preview');
                        }}
                        disabled={busy !== null}
                        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm dark:border-zinc-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={onSaveEdit}
                        disabled={busy !== null || !editText.trim() || editText === draft.content}
                        className="rounded-lg bg-zinc-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
                      >
                        {busy === 'save' ? 'Saving…' : 'Save edits'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {!closed ? (
              <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onApprove}
                    disabled={busy !== null}
                    className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {busy === 'approve'
                      ? 'Posting…'
                      : draft.status === 'approved' || draft.status === 'failed'
                        ? dryRun
                          ? '🧪 Retry (dry run)'
                          : '↻ Retry post'
                        : dryRun
                          ? '🧪 Simulate approve & post'
                          : '✓ Approve & post'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel(panel === 'rewrite' ? 'none' : 'rewrite')}
                    disabled={busy !== null}
                    className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
                  >
                    ✏️ Ask for a rewrite
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel(panel === 'topics' ? 'none' : 'topics')}
                    disabled={busy !== null}
                    className="rounded-lg border border-zinc-300 px-4 py-2.5 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
                  >
                    🔄 Another topic
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel(panel === 'decline' ? 'none' : 'decline')}
                    disabled={busy !== null}
                    className="rounded-lg border border-red-300 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-950"
                  >
                    ✕ Decline
                  </button>
                </div>
                {busy && busy !== 'save' && busy !== 'approve' && busy !== 'decline' ? (
                  <p className="mt-3 text-xs text-zinc-500">
                    Working… free-tier models can take 20–60 seconds. Keep this tab open.
                  </p>
                ) : null}
              </section>
            ) : null}

            {panel === 'rewrite' && !closed ? (
              <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
                <h2 className="text-base font-semibold">Ask for a rewrite</h2>
                <p className="mt-1 text-sm text-zinc-500">Same topic. Your notes are treated as direction, not text to paste.</p>

                <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">Make it…</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {GOAL_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => toggle(goals, setGoals, chip)}
                      disabled={busy !== null}
                      className={
                        'rounded-full border px-3 py-1.5 text-xs ' +
                        (goals.includes(chip)
                          ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                          : 'border-zinc-300 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900')
                      }
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-zinc-500">What&apos;s wrong?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PROBLEM_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => toggle(problems, setProblems, chip)}
                      disabled={busy !== null}
                      className={
                        'rounded-full border px-3 py-1.5 text-xs ' +
                        (problems.includes(chip)
                          ? 'border-red-700 bg-red-700 text-white'
                          : 'border-zinc-300 text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900')
                      }
                    >
                      {chip}
                    </button>
                  ))}
                </div>

                {keepPhrases.length ? (
                  <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900">
                    <p className="font-semibold">Keeping verbatim ({keepPhrases.length})</p>
                    <ul className="mt-1 space-y-1">
                      {keepPhrases.map((p) => (
                        <li key={p} className="flex items-start justify-between gap-2">
                          <span>“{p}”</span>
                          <button type="button" onClick={() => setKeepPhrases(keepPhrases.filter((x) => x !== p))} className="text-red-600 hover:underline">
                            remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <label htmlFor="rewrite-notes" className="mt-4 block text-sm font-medium">
                  Anything else?
                </label>
                <textarea
                  id="rewrite-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  maxLength={800}
                  disabled={busy !== null}
                  placeholder="e.g. the hook is weak — start with the failed sprint. Drop the Agile ceremony bit."
                  className="mt-2 w-full rounded-lg border border-zinc-300 bg-white p-3 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                />

                <label className="mt-3 flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Remember this preference for future drafts
                </label>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onRevise}
                    disabled={busy !== null}
                    className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    {busy === 'rewrite' ? 'Rewriting…' : 'Rewrite this post'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel('none')}
                    disabled={busy !== null}
                    className="rounded-lg border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    Cancel
                  </button>
                </div>
              </section>
            ) : null}

            {panel === 'topics' && !closed ? (
              <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
                <h2 className="text-base font-semibold">Pick another topic</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  The rewrite becomes a new version — the current draft stays in history.
                </p>

                <div className="mt-4 flex flex-col gap-3">
                  {draft.topics.map((t, i) => {
                    const current = t.title === draft.chosen_topic;
                    return (
                      <div key={`${t.title}-${i}`} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold">
                              #{i + 1} {t.title} {current ? <span className="text-xs font-normal text-zinc-500">(current)</span> : null}
                            </p>
                            {t.why ? <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{t.why}</p> : null}
                            {t.angle ? <p className="mt-1 text-xs text-zinc-500">Angle: {t.angle}</p> : null}
                            <p className="mt-1 text-xs text-zinc-400">
                              {t.source}
                              {t.publishedAt ? ` · ${t.publishedAt}` : ''}
                              {t.confidence ? ` · ${t.confidence} confidence` : ''}
                            </p>
                          </div>
                          {!current ? (
                            <button
                              type="button"
                              onClick={() => onPickTopic(i + 1)}
                              disabled={busy !== null}
                              className="shrink-0 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
                            >
                              {busy === `pick-${i + 1}` ? 'Writing…' : 'Write this one'}
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                  <p className="text-sm font-medium">Want fresh candidates?</p>
                  <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={direction}
                      onChange={(e) => setDirection(e.target.value)}
                      disabled={busy !== null}
                      placeholder="Direction (optional): AI review capacity, enterprise rollouts…"
                      className="flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                    />
                    <button
                      type="button"
                      onClick={onRefreshTopics}
                      disabled={busy !== null}
                      className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
                    >
                      {busy === 'scout' ? 'Scouting…' : 'Get 3 fresh topics'}
                    </button>
                  </div>

                  {freshTopics ? (
                    <div className="mt-3 flex flex-col gap-3">
                      {freshTopics.length ? (
                        freshTopics.map((t, i) => (
                          <div key={`${t.title}-fresh-${i}`} className="rounded-lg border border-blue-200 bg-blue-50/40 p-3 dark:border-blue-900 dark:bg-blue-950/20">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <p className="text-sm font-semibold">{t.title}</p>
                                {t.why ? <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{t.why}</p> : null}
                                {t.angle ? <p className="mt-1 text-xs text-zinc-500">Angle: {t.angle}</p> : null}
                                <p className="mt-1 text-xs text-zinc-400">
                                  {t.source}
                                  {t.publishedAt ? ` · ${t.publishedAt}` : ''}
                                  {t.sourceUrl ? (
                                    <>
                                      {' · '}
                                      <a href={t.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">
                                        source
                                      </a>
                                    </>
                                  ) : null}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => onUseTopic(t)}
                                disabled={busy !== null}
                                className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                              >
                                {busy === `use-${t.title}` ? 'Writing…' : 'Write this one'}
                              </button>
                            </div>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-zinc-500">No fresh candidates came back. Try a slightly different direction.</p>
                      )}
                    </div>
                  ) : null}
                </div>

                <button
                  type="button"
                  onClick={() => setPanel('none')}
                  disabled={busy !== null}
                  className="mt-4 rounded-lg border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                >
                  Cancel
                </button>
              </section>
            ) : null}

            {panel === 'decline' && !closed ? (
              <section className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm dark:border-red-900 dark:bg-zinc-950">
                <h2 className="text-base font-semibold">Decline this week</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Nothing is posted, reminders stop, and the draft moves to your archive. You can still find it in the
                  dashboard list.
                </p>
                <label htmlFor="decline-reason" className="mt-4 block text-sm font-medium">
                  Why are you declining?
                </label>
                <select
                  id="decline-reason"
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  disabled={busy !== null}
                  className="mt-2 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {DECLINE_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <label className="mt-3 flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                  <input type="checkbox" checked={declineRemember} onChange={(e) => setDeclineRemember(e.target.checked)} />
                  Remember this preference for future drafts
                </label>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onDecline}
                    disabled={busy !== null}
                    className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
                  >
                    {busy === 'decline' ? 'Declining…' : 'Decline this draft'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel('none')}
                    disabled={busy !== null}
                    className="rounded-lg border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
                  >
                    Cancel
                  </button>
                </div>
              </section>
            ) : null}

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
              <h2 className="text-base font-semibold">Versions</h2>
              <p className="mt-1 text-sm text-zinc-500">
                Every rewrite, manual edit and revert is kept here so you can compare or restore.
              </p>
              {versions.length ? (
                <ol className="mt-4 flex flex-col gap-3">
                  {versions.map((v) => (
                    <li key={v.id} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs text-zinc-500">
                          <span className="font-semibold text-zinc-700 dark:text-zinc-300">v{v.version}</span> · {v.mode ?? 'edit'} ·{' '}
                          {fmtDateTime(v.created_at)}
                          {v.content === draft.content ? ' · current' : ''}
                        </div>
                        {!closed && v.content !== draft.content ? (
                          <button
                            type="button"
                            onClick={() => onRevert(v)}
                            disabled={busy !== null}
                            className="rounded-lg border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-900"
                          >
                            {busy === 'revert' ? 'Restoring…' : 'Restore this version'}
                          </button>
                        ) : null}
                      </div>
                      {v.feedback ? (
                        <p className="mt-1 text-xs text-zinc-500">Notes: {v.feedback}</p>
                      ) : null}
                      <details className="mt-2">
                        <summary className="cursor-pointer text-xs text-zinc-500">Show text ({countWords(v.content)} words)</summary>
                        <pre className="mt-2 whitespace-pre-wrap font-sans text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                          {v.content}
                        </pre>
                      </details>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-3 text-sm text-zinc-500">No saved versions yet.</p>
              )}
            </section>
          </div>

          {/* Right column: why this topic + checks */}
          <aside className="flex flex-col gap-5">
            <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Why this topic</h2>
              <h3 className="mt-2 text-base font-semibold">{topic.title}</h3>
              {topic.angle ? <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">{topic.angle}</p> : null}
              {topic.why ? <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{topic.why}</p> : null}

              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                {topic.sourceUrl ? (
                  <a href={topic.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">
                    {topic.source || 'Source'}
                  </a>
                ) : (
                  <span>{topic.source}</span>
                )}
                {topic.publishedAt ? <span>· {topic.publishedAt}</span> : null}
                {topic.confidence ? <span>· {topic.confidence} confidence</span> : null}
                {topic.sourceVerified === true ? <span className="text-emerald-700">· source verified ✓</span> : null}
                {topic.sourceVerified === false ? <span className="text-amber-700">· source fetch failed</span> : null}
              </div>

              {topic.facts?.length ? (
                <div className="mt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Confirmed facts</p>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-zinc-700 dark:text-zinc-300">
                    {topic.facts.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {topic.deliveryImpact ? (
                <p className="mt-3 text-sm text-zinc-700 dark:text-zinc-300">
                  <strong className="font-semibold">Delivery impact:</strong> {topic.deliveryImpact}
                </p>
              ) : null}
              {topic.roiAngle ? (
                <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">
                  <strong className="font-semibold">ROI lens:</strong> {topic.roiAngle}
                </p>
              ) : null}
              {topic.bottleneck ? (
                <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-300">
                  <strong className="font-semibold">Bottleneck:</strong> {topic.bottleneck}
                </p>
              ) : null}
              {topic.myRead ? (
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
                  <strong className="font-semibold">My read:</strong> {topic.myRead}
                </p>
              ) : null}
              {topic.corroboratingSource ? (
                <p className="mt-2 text-xs text-zinc-500">
                  Cross-check: {topic.corroboratingSource}
                  {topic.corroboratingUrl ? (
                    <>
                      {' · '}
                      <a href={topic.corroboratingUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">
                        link
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              {topic.research ? (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-zinc-500">Article research excerpt</summary>
                  <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-zinc-500">
                    {topic.research.slice(0, 1500)}
                  </p>
                </details>
              ) : null}
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500">Pre-send checks</h2>
              {issues.length === 0 ? (
                <p className="mt-2 text-sm text-emerald-700">✓ Automated quality checks passed.</p>
              ) : (
                <>
                  <p className="mt-2 text-xs text-zinc-500">
                    Advisory flags on the current text (a rewrite re-runs these automatically):
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-sm text-amber-800 dark:text-amber-400">
                    {issues.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </aside>
        </div>
      </div>
    </main>
  );
}
