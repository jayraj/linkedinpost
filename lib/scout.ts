import { generateText, stepCountIs, tool } from 'ai';
import { z } from 'zod';
import type { Topic } from './db';
import { generateWithFallback } from './llm';
import { enrichTopic } from './research';
import { webSearch } from './search';

export interface ScoutOptions {
  /** Titles of recent drafts to avoid repeating. */
  avoidTitles?: string[];
  /** Optional direction from the author for a different topic. */
  direction?: string;
}

/** Hard freshness gate: a "weekly signal" must actually be recent. */
const MAX_AGE_DAYS = 14;

function isRecent(topic: Topic): boolean {
  if (!topic.publishedAt) return false;
  const published = Date.parse(topic.publishedAt);
  if (!Number.isFinite(published)) return false;
  return Date.now() - published <= MAX_AGE_DAYS * 86_400_000;
}

const SYSTEM = `You are the research scout for "The AI Delivery Signal", a weekly LinkedIn briefing for heads of engineering.

Find one current AI news story with real consequences for project delivery and ROI, then give 3 candidate stories (best first). Each candidate is a different news item the author could post about this week.

What qualifies:
- Recent AI news: strongly prefer the last 7 days; nothing older than 14 days. It must have a clear enterprise / software delivery / project delivery / ROI angle.
- Prefer: agentic coding, AI in planning/estimation/QA/governance, enterprise AI rollouts, delivery productivity evidence, AI cost/risk, failed deployments, regulation that changes delivery.
- Avoid: generic model launches with no delivery consequence, rumor, opinion-only pieces, tool tutorials, and hype.

Rules:
- Use web_search efficiently: run 2–3 targeted searches, then stop. You have a small step budget on free-tier models.
- Every candidate must have a real source name, URL, and publication date (YYYY-MM-DD).
- Facts must be grounded in the source snippets. Do not invent numbers or quotes.
- Keep the analysis qualitative. Do not include percentages, dollar amounts, or made-up metrics.
- Separate confirmed facts from interpretation.
- Give each candidate an "angle": the one specific, non-obvious thesis an experienced delivery leader would argue about this story (not a summary).
- Rank by: (1) recency, (2) relevance to delivery/ROI, (3) leadership debate potential, (4) source credibility, (5) how fresh the angle is.`;

function parseTopic(t: Partial<Topic>, i: number): Topic {
  const facts = Array.isArray(t.facts) ? t.facts.map(String).filter(Boolean).slice(0, 4) : [];
  const confidence = String(t.confidence ?? 'medium').toLowerCase();
  return {
    title: String(t.title ?? `AI signal ${i + 1}`).trim(),
    why: String(t.why ?? '').trim(),
    source: String(t.source ?? 'web').trim(),
    sourceUrl: String(t.sourceUrl ?? '').trim(),
    publishedAt: String(t.publishedAt ?? '').trim() || undefined,
    facts: facts.length ? facts : undefined,
    deliveryImpact: String(t.deliveryImpact ?? '').trim() || undefined,
    roiAngle: String(t.roiAngle ?? '').trim() || undefined,
    bottleneck: String(t.bottleneck ?? '').trim() || undefined,
    myRead: String(t.myRead ?? '').trim() || undefined,
    angle: String(t.angle ?? '').trim() || undefined,
    corroboratingSource: String(t.corroboratingSource ?? '').trim() || undefined,
    corroboratingUrl: String(t.corroboratingUrl ?? '').trim() || undefined,
    confidence: ['high', 'medium', 'low'].includes(confidence) ? confidence : 'medium',
  };
}

export function parseTopics(text: string): Topic[] {
  const jsonStr = text.match(/\[[\s\S]*\]/)?.[0];
  if (!jsonStr) throw new Error(`Scout returned no JSON: ${text.slice(0, 300)}`);
  const parsed = JSON.parse(jsonStr) as Array<Partial<Topic>>;
  if (!Array.isArray(parsed) || parsed.length < 1) {
    throw new Error(`Scout JSON malformed or empty: ${jsonStr.slice(0, 300)}`);
  }
  const topics = parsed
    .slice(0, 3)
    .map(parseTopic)
    .filter((t) => t.title && t.sourceUrl && isRecent(t));
  if (!topics.length) throw new Error(`Scout returned no candidates with a source URL published in the last ${MAX_AGE_DAYS} days.`);
  return topics;
}

/**
 * Agentic trend scout: an LLM loop with web_search (free sources first).
 * Returns 3 AI delivery/ROI news candidates, strongest first. The top candidate
 * is enriched with the actual source article text before writing.
 */
export async function scoutTopics(opts: ScoutOptions = {}): Promise<Topic[]> {
  const today = new Date().toISOString().slice(0, 10);
  const avoid = opts.avoidTitles?.filter(Boolean).slice(0, 6) ?? [];

  const { text } = await generateWithFallback('scout', (model) =>
    generateText({
      model,
      system: SYSTEM,
      maxRetries: 1,
      prompt: `Research current AI news for "The AI Delivery Signal" week of ${today}.
Today is ${new Date().toDateString()}.
${opts.direction ? `\nThe author asked for a DIFFERENT topic in this direction: ${opts.direction}\nFind a current, credible story matching that direction.\n` : ''}
Pick 2–3 of these queries (do not run all):
- "enterprise AI project delivery news"
- "AI software engineering productivity ROI"
- "agentic AI software delivery bottleneck"
- "AI governance project management enterprise"
- "AI coding review quality risk enterprise"

${avoid.length ? `Avoid repeating these recent topics:\n${avoid.map((t) => `- ${t}`).join('\n')}` : ''}

Output STRICT JSON only — no prose, no markdown fence:
[
  {
    "title": "short headline",
    "why": "one sentence: why this matters to heads of engineering now",
    "source": "publication name",
    "sourceUrl": "https://...",
    "publishedAt": "YYYY-MM-DD",
    "angle": "the specific non-obvious thesis an experienced delivery leader would argue",
    "facts": ["confirmed fact 1", "confirmed fact 2"],
    "deliveryImpact": "how it changes planning/estimation/staffing/review/QA/governance/decision latency",
    "roiAngle": "qualitative ROI lens: where value or cost moves",
    "bottleneck": "the delivery bottleneck this exposes",
    "myRead": "the author's interpretation, clearly an interpretation",
    "corroboratingSource": "optional second source name or empty string",
    "corroboratingUrl": "optional https://... or empty string",
    "confidence": "high|medium|low"
  }
]

Exactly 3 objects. Every object must have a real sourceUrl and publishedAt.`,
      tools: {
        web_search: tool({
          description: 'Search the web for current AI/delivery news. Returns titles, URLs and snippets.',
          inputSchema: z.object({ query: z.string().describe('Search query') }),
          execute: async ({ query }) => {
            const hits = await webSearch(query, 5, MAX_AGE_DAYS);
            return hits.map((h) => ({ title: h.title, url: h.url, snippet: h.snippet.slice(0, 400) }));
          },
        }),
      },
      stopWhen: stepCountIs(5),
    }),
  );

  const topics = parseTopics(text);
  // Free direct fetch of the top article so the writer works from evidence, not a snippet.
  const enriched = await enrichTopic(topics[0]);
  return [enriched, ...topics.slice(1)];
}
