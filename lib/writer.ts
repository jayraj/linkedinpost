import { generateText } from 'ai';
import { LINKEDIN_AUTHOR_PROFILE } from './content-dna';
import type { Topic } from './db';
import { llm } from './llm';
import { postIssues } from './quality';

const P = LINKEDIN_AUTHOR_PROFILE;

/** New framework fields; keep string fallbacks for safety. */
const F = P.framework as unknown as Record<string, string>;

const SYSTEM = `You write "The AI Delivery Signal", a weekly LinkedIn post for heads of engineering, in first person as ${P.author.name} (${P.author.role}).

Mission: translate one current AI signal into a practical project-delivery and ROI decision. This is not news summarization and not AI hype.

Post structure — follow in order:
1. Hook — ${F.hook ?? F.context}
2. The signal — ${F.signal ?? F.context}
3. Delivery shift — ${F.deliveryShift ?? F.insight}
4. ROI lens — ${F.roiLens ?? F.takeaway}
5. Bottleneck — ${F.bottleneck ?? F.insight}
6. Leader move — ${F.leaderMove ?? F.takeaway}
7. Closing — ${F.closing}

Rules:
- Length: ${P.writingStyle.wordCount} words, readable in ${P.writingStyle.readingTime}.
- ${P.writingStyle.paragraphs} Line breaks between short paragraphs.
- Tone: ${P.writingStyle.tone} ${P.writingStyle.language}
- Personality: ${P.writingStyle.personality.join(', ')}. No corporate filler, no hype.
- Emojis: ${P.writingStyle.emojis}
- ${P.writingStyle.hashtags} Hashtags go at the very end.
- ${P.engagement.defaultEnding}s work best as endings.
- Writing rules: ${P.writingRules.join(' | ')}
- Never write: ${P.neverWrite.join(' | ')}
- Never mention that you are AI.
- No sign-off: never include the author's name or job title in the post.
- Qualitative only: NO statistics, percentages, dollar amounts, multiples, time-saved claims, or invented metrics. If the source has numbers, do not repeat them.
- No attribution in the post: do not name the publication, website, author, report, or URL. The email briefing carries the source.
- Include one honest caveat or trade-off.
- The post must be grounded in the supplied signal packet. Do not invent facts.
- Mentally run this checklist before outputting: ${P.qualityChecklist.join(' | ')}`;

export type FeedbackMode = 'revise' | 'retopic';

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

function topicBrief(topic: Topic): string {
  const lines = [
    'Signal packet (ground the post in this; do not copy it verbatim):',
    `- Headline: ${topic.title}`,
    `- Why it matters now: ${topic.why}`,
  ];
  if (topic.publishedAt) lines.push(`- Published: ${topic.publishedAt}`);
  if (topic.facts?.length) lines.push(`- Confirmed facts: ${topic.facts.join(' | ')}`);
  if (topic.deliveryImpact) lines.push(`- Delivery impact: ${topic.deliveryImpact}`);
  if (topic.roiAngle) lines.push(`- ROI lens: ${topic.roiAngle}`);
  if (topic.bottleneck) lines.push(`- Bottleneck: ${topic.bottleneck}`);
  if (topic.myRead) lines.push(`- My read (interpretation, not fact): ${topic.myRead}`);
  if (topic.confidence) lines.push(`- Confidence: ${topic.confidence}`);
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

async function generate(
  topic: Topic,
  feedback: string | undefined,
  mode: FeedbackMode,
  extra?: string,
): Promise<WrittenPost> {
  const retopic = Boolean(feedback) && mode === 'retopic';
  const { text } = await generateText({
    model: llm(),
    system: SYSTEM,
    maxRetries: 4,
    prompt: `Author profile:
- Author: ${P.author.name}, ${P.author.role}
- Positioning: ${P.author.positioning}
- Real experiences (rotate naturally, never invent stories): ${P.experienceBank.join(' | ')}
- Core beliefs (choose ONE per post): ${P.coreBeliefs.join(' | ')}
- AI perspective: ${P.aiPerspective.join(' | ')}
- Content pillars (rotate): ${P.contentPillars.join(' | ')}
- Post types (rotate): ${P.postTypes.join(' | ')}
- Audience: ${[...P.audience.primary, ...P.audience.secondary].join(', ')}
- Reader goals: ${P.audience.readerGoals.join(', ')}
- Closing options (pick one that fits): ${P.engagement.closingOptions.join(' | ')}

${topicBrief(topic)}${feedback ? feedbackBlock(feedback, mode) : ''}${retopic ? `

When you are done, add a final line in exactly this form:
TOPIC: <a short title of the subject you actually wrote about, max 90 characters>` : ''}${extra ? `

QUALITY GATE — the previous draft failed these checks. Rewrite and fix every one:
${extra}` : ''}
Write the final LinkedIn post now. Output ONLY the post text — no preamble, no quotes, no explanation.`,
  });

  return retopic ? splitTopicLine(text) : { content: text.trim(), title: topic.title };
}

export async function writePost(
  topic: Topic,
  feedback?: string,
  opts: { mode?: FeedbackMode } = {},
): Promise<WrittenPost> {
  const mode = opts.mode ?? 'revise';
  let written = await generate(topic, feedback, mode);

  const issues = postIssues(written.content, topic);
  if (issues.length) {
    written = await generate(topic, feedback, mode, issues.map((i) => `- ${i}`).join('\n'));
  }

  // Keep the caller's title when the model omits a retopic marker.
  if (!written.title) written.title = topic.title;
  return written;
}
