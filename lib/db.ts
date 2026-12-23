import { neon } from '@neondatabase/serverless';

/**
 * One AI news signal. The first four fields existed before the AI-delivery
 * refocus; the rest are optional so old drafts (and revisions that fall back to
 * a plain title) keep parsing.
 */
export interface Topic {
  title: string;
  why: string;
  source: string;
  sourceUrl: string;
  /** ISO date (YYYY-MM-DD) the story was published. */
  publishedAt?: string;
  /** Confirmed facts from the source, kept separate from interpretation. */
  facts?: string[];
  /** How the story changes planning, estimation, staffing, review, QA or governance. */
  deliveryImpact?: string;
  /** Qualitative ROI angle: where value or cost moves. */
  roiAngle?: string;
  /** The delivery bottleneck the story exposes. */
  bottleneck?: string;
  /** The author's read, explicitly separate from the confirmed facts. */
  myRead?: string;
  /** Optional independent cross-check for the same claim. */
  corroboratingSource?: string;
  corroboratingUrl?: string;
  confidence?: 'high' | 'medium' | 'low' | string;
  /** The specific take/angle for the post (thesis), added by the upgraded scout. */
  angle?: string;
  /** Extracted article text from the source URL (free direct fetch). */
  research?: string;
  /** Whether the source URL resolved during enrichment. */
  sourceVerified?: boolean;
}
export interface Draft {
  id: string; week_of: string; topics: Topic[]; chosen_topic: string;
  content: string; status: 'pending'|'approved'|'posted'|'expired'|'failed'|'declined';
  token_expires: string; created_at: string; updated_at: string;
}
export interface DraftVersion {
  id: string;
  draft_id: string;
  version: number;
  content: string;
  chosen_topic: string;
  topics: Topic[];
  feedback: string | null;
  mode: string | null;
  created_at: string;
}

let _sql: ReturnType<typeof neon> | undefined;
export function db() { if (!process.env.DATABASE_URL) throw new Error('Missing DATABASE_URL'); return (_sql ??= neon(process.env.DATABASE_URL)); }

function parseTopics(v: unknown): Topic[] { if (typeof v==='string') return JSON.parse(v) as Topic[]; return (v??[]) as Topic[]; }
function rows<T extends Record<string,unknown>>(r: unknown): T[] {
  if (!r) return [];
  if (Array.isArray(r)) return r as T[];
  if (typeof r === 'object' && r !== null && 'rows' in r && Array.isArray((r as { rows?: unknown }).rows)) {
    return (r as { rows: T[] }).rows;
  }
  return [r as T];
}

export function rowToDraft(r: Record<string,unknown>): Draft {
  return { id: String(r.id), week_of: String(r.week_of), topics: parseTopics(r.topics), chosen_topic: String(r.chosen_topic), content: String(r.content), status: r.status as Draft['status'], token_expires: String(r.token_expires), created_at: String(r.created_at), updated_at: String(r.updated_at) };
}

export async function listDrafts(): Promise<Draft[]> {
  const res = await db()`SELECT * FROM drafts ORDER BY week_of DESC, created_at DESC`;
  return rows<Record<string,unknown>>(res).map(rowToDraft);
}
export async function getDraft(id: string): Promise<Draft|null> {
  const res = await db()`SELECT * FROM drafts WHERE id=${id}`;
  const r = rows<Record<string,unknown>>(res); return r.length ? rowToDraft(r[0]) : null;
}
export async function getDraftForWeek(weekOf: string): Promise<Draft|null> {
  const res = await db()`SELECT * FROM drafts WHERE week_of=${weekOf} ORDER BY created_at DESC`;
  const r = rows<Record<string,unknown>>(res); return r.length ? rowToDraft(r[0]) : null;
}
export async function createDraft(d: {weekOf: string; topics: Topic[]; chosenTopic: string; content: string; tokenExpires: Date}): Promise<Draft> {
  const res = await db()`INSERT INTO drafts (week_of,topics,chosen_topic,content,token_expires) VALUES (${d.weekOf},${JSON.stringify(d.topics)},${d.chosenTopic},${d.content},${d.tokenExpires.toISOString()}) RETURNING *`;
  const r = rows<Record<string,unknown>>(res); return rowToDraft(r[0]);
}
export async function updateDraft(id: string, patch: {content?:string; chosenTopic?:string; status?:Draft['status']; topics?:Topic[]}): Promise<void> {
  const topics = patch.topics ? JSON.stringify(patch.topics) : null;
  await db()`UPDATE drafts SET content=COALESCE(${patch.content??null},content), chosen_topic=COALESCE(${patch.chosenTopic??null},chosen_topic), status=COALESCE(${patch.status??null},status), topics=COALESCE(${topics}::jsonb,topics), updated_at=now() WHERE id=${id}`;
}
export async function logAction(draftId: string|null, action: string, detail: Record<string,unknown>={}) {
  await db()`INSERT INTO post_log (draft_id,action,detail) VALUES (${draftId},${action},${JSON.stringify(detail)})`;
}
export async function hasRecentLog(action: string, withinHours: number): Promise<boolean> {
  const res = await db()`SELECT 1 FROM post_log WHERE action=${action} AND created_at>now()-make_interval(hours=>${withinHours}) LIMIT 1`;
  const r = rows<Record<string,unknown>>(res); return r.length>0;
}
export function currentMonday(): string {
  const now = new Date(); const day = now.getUTCDay(); const diff=(day+6)%7;
  const mon = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-diff));
  return mon.toISOString().slice(0,10);
}

/** Snapshot of one draft version. Best-effort: never breaks the writing flow. */
export async function addDraftVersion(v: {
  draftId: string;
  content: string;
  chosenTopic: string;
  topics: Topic[];
  feedback?: string | null;
  mode?: string | null;
}): Promise<number | null> {
  try {
    const res = await db()`
      INSERT INTO draft_versions (draft_id, version, content, chosen_topic, topics, feedback, mode)
      SELECT ${v.draftId}, COALESCE(MAX(version),0)+1, ${v.content}, ${v.chosenTopic}, ${JSON.stringify(v.topics)}::jsonb, ${v.feedback ?? null}, ${v.mode ?? null}
      FROM draft_versions WHERE draft_id=${v.draftId}
      RETURNING version`;
    const r = rows<Record<string, unknown>>(res);
    return r.length ? Number(r[0].version) : null;
  } catch (e) {
    console.warn('[db] addDraftVersion failed (run db/schema.sql?):', e instanceof Error ? e.message : String(e));
    return null;
  }
}

export async function listDraftVersions(draftId: string): Promise<DraftVersion[]> {
  try {
    const res = await db()`SELECT * FROM draft_versions WHERE draft_id=${draftId} ORDER BY version DESC`;
    return rows<Record<string, unknown>>(res).map((r) => ({
      id: String(r.id),
      draft_id: String(r.draft_id),
      version: Number(r.version),
      content: String(r.content),
      chosen_topic: String(r.chosen_topic),
      topics: parseTopics(r.topics),
      feedback: r.feedback == null ? null : String(r.feedback),
      mode: r.mode == null ? null : String(r.mode),
      created_at: String(r.created_at),
    }));
  } catch (e) {
    console.warn('[db] listDraftVersions failed (run db/schema.sql?):', e instanceof Error ? e.message : String(e));
    return [];
  }
}

/** Durable style preferences learned from feedback / declines. */
export async function addStyleMemory(rule: string, source: string = 'feedback'): Promise<void> {
  const clean = rule.trim().slice(0, 400);
  if (!clean) return;
  try {
    await db()`INSERT INTO style_memory (rule, source) VALUES (${clean}, ${source}) ON CONFLICT (rule) DO NOTHING`;
  } catch (e) {
    console.warn('[db] addStyleMemory failed (run db/schema.sql?):', e instanceof Error ? e.message : String(e));
  }
}

export async function listStyleMemories(limit: number = 12): Promise<string[]> {
  try {
    const res = await db()`SELECT rule FROM style_memory ORDER BY created_at DESC LIMIT ${limit}`;
    return rows<Record<string, unknown>>(res).map((r) => String(r.rule));
  } catch (e) {
    console.warn('[db] listStyleMemories failed (run db/schema.sql?):', e instanceof Error ? e.message : String(e));
    return [];
  }
}
