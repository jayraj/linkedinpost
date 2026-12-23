'use server';

import { revalidatePath } from 'next/cache';
import {
  addDraftVersion,
  addStyleMemory,
  getDraft,
  listDraftVersions,
  listDrafts,
  logAction,
  updateDraft,
  type Draft,
  type DraftVersion,
  type Topic,
} from '@/lib/db';
import { postIssues } from '@/lib/quality';
import { applyRevision } from '@/lib/revision';
import { authorizeStudio } from '@/lib/studio-auth';
import { scoutTopics } from '@/lib/scout';

export interface StudioResult {
  ok: boolean;
  error?: string;
  draft?: Draft;
  versions?: DraftVersion[];
  issues?: string[];
  topics?: Topic[];
}

function topicFor(draft: Draft): Topic {
  return (
    draft.topics.find((t) => t.title === draft.chosen_topic) ??
    draft.topics[0] ?? { title: draft.chosen_topic, why: '', source: '', sourceUrl: '' }
  );
}

async function payload(draft: Draft): Promise<StudioResult> {
  const [versions] = await Promise.all([listDraftVersions(draft.id)]);
  return {
    ok: true,
    draft,
    versions,
    issues: postIssues(draft.content, topicFor(draft)),
  };
}

function revalidate(id: string) {
  revalidatePath('/dashboard');
  revalidatePath(`/studio/${id}`);
}

export async function studioApprove({ id, token }: { id: string; token?: string }): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  try {
    const { approveAndPost } = await import('@/lib/approve');
    const result = await approveAndPost(id, { allowRetry: true });
    if (!result.ok) return { ok: false, error: result.error ?? 'Could not approve this draft' };
    revalidate(id);
    const d = await getDraft(id);
    return d ? payload(d) : { ok: true };
  } catch (e) {
    revalidate(id);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function studioSaveEdit({
  id,
  token,
  content,
  label,
}: {
  id: string;
  token?: string;
  content: string;
  label?: string;
}): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  const clean = content.trim();
  if (!clean) return { ok: false, error: 'Post text cannot be empty' };
  if (clean.length > 5000) return { ok: false, error: 'Post is too long (max 5000 characters)' };

  const d = await getDraft(id);
  if (!d) return { ok: false, error: 'Draft not found' };
  if (d.status === 'posted') return { ok: false, error: 'This draft is already posted' };
  if (d.status === 'declined') return { ok: false, error: 'This draft was declined' };
  if (d.status === 'expired') return { ok: false, error: 'This draft expired' };

  if (clean === d.content) {
    return payload(d);
  }

  await updateDraft(id, { content: clean });
  await addDraftVersion({
    draftId: id,
    content: clean,
    chosenTopic: d.chosen_topic,
    topics: d.topics,
    mode: label || 'manual-edit',
  });
  await logAction(id, 'manual_edit', { length: clean.length, label: label ?? 'manual-edit' });
  revalidate(id);
  const next = await getDraft(id);
  return next ? payload(next) : { ok: false, error: 'Draft not found after save' };
}

export async function studioRevise({
  id,
  token,
  mode,
  notes,
  keepPhrases,
  remember,
}: {
  id: string;
  token?: string;
  mode: 'revise' | 'retopic';
  notes: string;
  keepPhrases?: string[];
  remember?: boolean;
}): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  const cleanNotes = notes.trim();
  if (!cleanNotes) return { ok: false, error: 'Pick a quick fix or describe what to change.' };

  try {
    const result = await applyRevision(id, cleanNotes, mode, {
      keepPhrases: keepPhrases?.map((p) => p.trim()).filter(Boolean),
      rememberRule: remember ? `Preferred correction: ${cleanNotes}` : undefined,
    });
    if (!result.ok) return { ok: false, error: result.error };
    revalidate(id);
    const d = await getDraft(id);
    return d ? payload(d) : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function studioPickTopic({
  id,
  token,
  n,
}: {
  id: string;
  token?: string;
  n: number;
}): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  const d = await getDraft(id);
  if (!d) return { ok: false, error: 'Draft not found' };
  if (n < 1 || n > d.topics.length) return { ok: false, error: `This draft only has ${d.topics.length} candidate(s)` };
  try {
    const result = await applyRevision(id, `User wants topic #${n}`, 'retopic');
    if (!result.ok) return { ok: false, error: result.error };
    revalidate(id);
    const next = await getDraft(id);
    return next ? payload(next) : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Write about an explicitly chosen (possibly freshly scouted) topic. */
export async function studioUseTopic({
  id,
  token,
  topic,
}: {
  id: string;
  token?: string;
  topic: Topic;
}): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  try {
    const result = await applyRevision(id, `Write about this topic: ${topic.title}`, 'retopic', {
      topicOverride: topic,
    });
    if (!result.ok) return { ok: false, error: result.error };
    revalidate(id);
    const next = await getDraft(id);
    return next ? payload(next) : { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Re-scout 3 fresh candidates without touching the current draft. */
export async function studioRefreshTopics({
  id,
  token,
  direction,
}: {
  id: string;
  token?: string;
  direction?: string;
}): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  const d = await getDraft(id);
  if (!d) return { ok: false, error: 'Draft not found' };
  try {
    const avoidTitles = (await listDrafts()).slice(0, 6).map((x) => x.chosen_topic).filter(Boolean);
    if (d.chosen_topic) avoidTitles.unshift(d.chosen_topic);
    const topics = await scoutTopics({ avoidTitles, direction: direction?.trim() || undefined });
    await logAction(id, 'rescouts', { direction: direction?.trim() ?? '', count: topics.length });
    return { ok: true, topics };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function studioDecline({
  id,
  token,
  reason,
  remember,
}: {
  id: string;
  token?: string;
  reason: string;
  remember?: boolean;
}): Promise<StudioResult> {
  if (!(await authorizeStudio(id, token))) return { ok: false, error: 'Unauthorized' };
  const d = await getDraft(id);
  if (!d) return { ok: false, error: 'Draft not found' };
  if (d.status === 'posted') return { ok: false, error: 'This draft is already posted' };
  if (d.status === 'expired') return { ok: false, error: 'This draft already expired' };

  await updateDraft(id, { status: 'declined' });
  await logAction(id, 'declined', { reason, remembered: Boolean(remember), topic: d.chosen_topic });
  if (remember && reason) {
    await addStyleMemory(`Avoid topics like "${d.chosen_topic}" — declined because: ${reason}`, 'decline');
  }
  revalidate(id);
  const next = await getDraft(id);
  return next ? payload(next) : { ok: true };
}
