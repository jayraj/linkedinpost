import { generateText } from 'ai';
import { LINKEDIN_AUTHOR_PROFILE } from './content-dna';
import { listStyleMemories, type Topic } from './db';
import { generateWithFallback } from './llm';
import { postIssues } from './quality';

const P = LINKEDIN_AUTHOR_PROFILE;

const EXEMPLARS = P.voiceExemplars
  .map((e, i) => `Example ${i + 1} (${e.why}):\n${e.post}`)
  .join('\n\n---\n\n');

const SLOP = P.aiSlopPatterns.join(' | ');

const SYSTEM = `You write "The AI Delivery Signal", a weekly LinkedIn post for heads of engineering, in first person as ${P.author.name} (${P.author.role}).

Mission: turn one current AI signal into a practical, human point of view about project delivery and ROI. Not a news summary. Not hype. Not a template.

## The bar — study these examples of the voice
${EXEMPLARS}

## How a strong post is built
- One sharp idea. Pick ONE argument about delivery/ROI from the signal packet and commit to it.
- Open with a concrete line that earns the next line: a tension, an observation, a contrast, a small scene, or a clean claim. No throat-clearing.
- Make the consequence visible in real work: planning, review queues, estimation, QA, decision latency, rework, ownership.
- Use plain, specific language. "The queue between done and live" beats "delivery throughput optimization".
- Ground the post in the supplied signal packet and research excerpt. You may reference what happened and what it means, but never invent facts, people, stories or numbers.
- Include one honest caveat, limit, or trade-off — stated casually, like a person thinking, not as a disclaimer.
- Close in a way that genuinely invites peers to compare notes. A question is fine when it's natural.
- Show your read as your read ("I think", "my read", "the part I keep coming back to") instead of asserting opinion as fact.
- Not every post maps to these beats, but most strong ones move through: hook/tension → the signal → what shifts in delivery or ROI → practical leader implication → caveat → invitation. Follow it naturally; never label the sections and never sound like a checklist.

## Hard rules
- Length: 140–240 words. Readable in 60–90 seconds. Short paragraphs with whitespace.
- Tone: ${P.writingStyle.tone} ${P.writingStyle.language}
- Personality: ${P.writingStyle.personality.join(', ')}. No corporate filler.
- Emojis: none. Hashtags: none (the app stores them separately) — do not add hashtags.
- Writing rules: ${P.writingRules.join(' | ')}
- Never write: ${P.neverWrite.join(' | ')}
- Avoid these AI tells completely: ${SLOP}
- Never mention that you are an AI. Never include the author's name or job title as a sign-off.
- Qualitative only: NO statistics, percentages, dollar amounts, multiples, time-saved claims or invented metrics. Do not repeat numbers from the source. "40 seconds" or "three months" as a plain human detail is fine only when it comes straight from the source or the experience bank — never as a performance metric.
- No attribution in the post: do not name the publication, website, author, report or URL. The email briefing carries the source.
- Do not invent personal anecdotes. The real experiences below may be used only where they genuinely fit the topic.
- Mentally run this checklist before outputting: ${P.qualityChecklist.join(' | ')}`;

const CRITIC_SYSTEM = `You are the final editor for a LinkedIn post by ${P.author.name} (${P.author.role}), whose voice is calm, specific, practical and allergic to hype.

Read the draft like a skeptical engineering leader scrolling LinkedIn, then silently fix it and return ONLY the rewritten post.

Judge it on:
1. Hook — would the first line make a busy engineering leader read the second?
2. One sharp idea — or is it a pile of generic observations?
3. Specificity — concrete delivery/ROI consequence instead of abstractions ("cycle time, rework, review queue, decision latency").
4. Credibility — grounded in the signal packet; no invented facts, stories or numbers; no source names or URLs.
5. Human voice — natural rhythm, contractions, occasional short sentence; zero AI tells.
6. Caveat — one honest limit or trade-off, stated naturally.
7. Ending — invites discussion without sounding like a form.
8. Length — 140–240 words.

Rules for the rewrite:
- Keep the same thesis and format. Improve what's weak; never pad.
- Do not add statistics, percentages, dollar figures, source names, URLs, emojis or hashtags.
- Do not add facts that are not in the packet.
- Eliminate: ${SLOP}
- Output ONLY the rewritten post — no preamble, no notes, no quotes.`;

export type FeedbackMode = 'revise' | 'retopic';

export interface WriteOptions {
  mode?: FeedbackMode;
  /** Draft the notes refer to — keeps a revision anchored to what the author saw. */
  previousContent?: string;
  /** Exact sentences the author asked to keep. */
  keepPhrases?: string[];
}

function feedbackBlock(feedback: string, mode: FeedbackMode): string {
  const instruction =
    mode === 'retopic'
      ? `The author wants a DIFFERENT topic. {FEEDBACK} is their direction, not the post text to rewrite. Pick a subject that fits that direction and is still a current, credible AI signal with delivery/ROI consequences.`
      : `The author's revision notes on the previous draft (MUST address every point): {FEEDBACK}`;

  return `

Revision request — this replaces your normal topic choice:
${instruction.replace('{FEEDBACK}', feedback)}

Rules for a revision:
- Output ONLY the new post text — no preamble, no quotes, no explanation of what you changed.
- Never mention the previous draft, the notes, "feedback", or that anything was rewritten.
- Keep the author's voice, structure, length and rules above unchanged.`;
}

export interface WrittenPost {
  content: string;
  /** The topic title the post is about. */
  title: string;
}

export function topicBrief(topic: Topic): string {
  const lines = [
    'Signal packet (ground the post in this; do not copy it verbatim):',
    `- Headline: ${topic.title}`,
    `- Why it matters now: ${topic.why}`,
  ];
  if (topic.angle) lines.push(`- Suggested angle / thesis: ${topic.angle}`);
  if (topic.publishedAt) lines.push(`- Published: ${topic.publishedAt}`);
  if (topic.facts?.length) lines.push(`- Confirmed facts: ${topic.facts.join(' | ')}`);
  if (topic.deliveryImpact) lines.push(`- Delivery impact: ${topic.deliveryImpact}`);
  if (topic.roiAngle) lines.push(`- ROI lens: ${topic.roiAngle}`);
  if (topic.bottleneck) lines.push(`- Bottleneck: ${topic.bottleneck}`);
  if (topic.myRead) lines.push(`- My read (interpretation, not fact): ${topic.myRead}`);
  if (topic.confidence) lines.push(`- Confidence: ${topic.confidence}`);
  if (topic.research) lines.push(`- Research excerpt from the source article:\n${topic.research}`);
  return lines.join('\n');
}

function splitTopicLine(text: string): WrittenPost {
  const match = text.match(/\n\s*TOPIC:\s*(.+?)\s*$/i);
  if (!match) return { content: text.trim(), title: '' };
  const title = match[1].replace(/^["'“”]|["'“”]$/g, '').trim();
  const content = text.slice(0, match.index).trim();
  if (!title || title.length > 120 || !content) return { content: text.trim(), title: '' };
  return { content, title };
}

function clean(text: string): string {
  return text
    .replace(/^```(?:markdown|text)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function pickFormat(): string {
  const types = P.postTypes as readonly string[];
  const week = Math.floor(Date.now() / (7 * 86_400_000));
  return types[week % types.length];
}

async function styleMemoryBlock(): Promise<string> {
  const memories = await listStyleMemories(10);
  if (!memories.length) return '';
  return `\n\nAuthor preferences learned from previous feedback (follow these):\n${memories.map((m) => `- ${m}`).join('\n')}`;
}

async function generate(
  topic: Topic,
  feedback: string | undefined,
  mode: FeedbackMode,
  opts: WriteOptions & { extra?: string },
): Promise<WrittenPost> {
  const retopic = Boolean(feedback) && mode === 'retopic';
  const memories = await styleMemoryBlock();
  const previous = mode === 'revise' && opts.previousContent ? `

Previous draft (what the author is reacting to — do not repeat its weaknesses):
${opts.previousContent}` : '';
  const keep = opts.keepPhrases?.length
    ? `\n\nKeep these exact sentences from the previous draft (they work):\n${opts.keepPhrases.map((p) => `- ${p}`).join('\n')}` : '';

  const prompt = `Author profile:
- Author: ${P.author.name}, ${P.author.role}
- Positioning: ${P.author.positioning}
- Real experiences (use only when genuinely relevant; rotate naturally, never invent stories): ${P.experienceBank.join(' | ')}
- Core beliefs (choose the ONE that fits this signal): ${P.coreBeliefs.join(' | ')}
- AI perspective: ${P.aiPerspective.join(' | ')}
- Content pillars (rotate): ${P.contentPillars.join(' | ')}
- Audience: ${[...P.audience.primary, ...P.audience.secondary].join(', ')}
- Reader goals: ${P.audience.readerGoals.join(', ')}
- Closing options (pick or adapt one): ${P.engagement.closingOptions.join(' | ')}
- Suggested shape this week (use if it fits): ${pickFormat()}
${memories}

${topicBrief(topic)}${previous}${feedback ? feedbackBlock(feedback, mode) : ''}${keep}${retopic ? `

When you are done, add a final line in exactly this form:
TOPIC: <a short title of the subject you actually wrote about, max 90 characters>` : ''}${opts.extra ? `

QUALITY GATE — the previous draft failed these checks. Rewrite and fix every one:
${opts.extra}` : ''}
Write the final LinkedIn post now. Output ONLY the post text — no preamble, no explanation.`;

  const { text } = await generateWithFallback('writer', (model) =>
    generateText({
      model,
      system: SYSTEM,
      maxRetries: 1,
      prompt,
    }),
  );

  return retopic ? splitTopicLine(clean(text)) : { content: clean(text), title: topic.title };
}

/**
 * Second pass: an editor rewrite on the same free-tier model chain. One extra
 * call, and the biggest quality jump after grounding the brief in evidence.
 */
async function critiqueAndRewrite(
  draft: string,
  topic: Topic,
  feedback?: string,
  keepPhrases?: string[],
): Promise<string> {
  const prompt = `Signal packet:
${topicBrief(topic)}
${feedback ? `\nAuthor's notes that the final post must satisfy:\n${feedback}\n` : ''}${keepPhrases?.length ? `\nKeep these exact sentences:\n${keepPhrases.map((p) => `- ${p}`).join('\n')}\n` : ''}
Draft to edit:
---
${draft}
---
Rewrite it now. Output ONLY the final post text.`;

  try {
    const { text } = await generateWithFallback('critic', (model) =>
      generateText({
        model,
        system: CRITIC_SYSTEM,
        maxRetries: 1,
        prompt,
      }),
    );
    const rewritten = clean(text);
    return rewritten || draft;
  } catch (e) {
    console.warn('[writer] critic pass failed, keeping draft:', e instanceof Error ? e.message : String(e));
    return draft;
  }
}

export async function writePost(
  topic: Topic,
  feedback?: string,
  opts: WriteOptions = {},
): Promise<WrittenPost> {
  const mode = opts.mode ?? 'revise';
  let written = await generate(topic, feedback, mode, opts);

  written = { ...written, content: await critiqueAndRewrite(written.content, topic, feedback, opts.keepPhrases) };

  const issues = postIssues(written.content, topic);
  if (issues.length) {
    const fixed = await generate(topic, feedback, mode, {
      ...opts,
      extra: issues.map((i) => `- ${i}`).join('\n'),
    });
    // A fix pass may drop a retopic title; keep the one we already resolved.
    const title = fixed.title || written.title;
    written = { content: fixed.content, title };
  }

  return written;
}
