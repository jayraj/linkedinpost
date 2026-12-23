import type { Topic } from './db';

/** Claims that look like statistics. Model names (GPT-5, Claude 4) are fine. */
const NUMERIC_CLAIM =
  /(?:[$€£]\s?\d|\b\d+(?:\.\d+)?\s*(?:%|percent|x\b|times\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|million\b|billion\b|k\b|m\b)|\b(?:double|triple|quadruple)\b)/i;

const BANNED_PHRASES = [
  'delve',
  'unlock',
  'leverage',
  'game-changer',
  'game changer',
  'revolutionize',
  'revolutionise',
  'cutting-edge',
  'in today’s fast-paced',
  "in today's fast-paced",
  "in today's ever",
  "let's dive in",
  'let’s dive in',
  'let us dive in',
  "let's unpack",
  'buckle up',
  'here’s the thing',
  "here's the thing",
  'paradigm shift',
  'in the ever-evolving',
  'in today’s world',
  "in today's world",
  'the bottom line is',
  'at the end of the day',
  'it’s important to note',
  "it's important to note",
  'take it to the next level',
];

const GENERIC_SOURCES = new Set(['web', 'news', 'blog', 'article', 'press', 'report']);

export interface PostCheckOptions {
  minWords?: number;
  maxWords?: number;
}

/**
 * Deterministic pre-send check. This is a smoke test for the rules in the
 * writer prompt, not a substitute for them: it catches numbers, source leaks,
 * missing caveats and obvious AI-cliché language before an email goes out.
 */
export function postIssues(text: string, topic: Topic, opts: PostCheckOptions = {}): string[] {
  const content = text.trim();
  const issues: string[] = [];
  const lower = content.toLowerCase();

  if (!content) return ['Post is empty.'];

  const words = content.split(/\s+/).length;
  const min = opts.minWords ?? 120;
  const max = opts.maxWords ?? 260;
  if (words < min) issues.push(`Too short (${words} words; target ${min}+).`);
  if (words > max) issues.push(`Too long (${words} words; target ${max} or fewer).`);

  if (!content.includes('?')) issues.push('Add a genuine closing question.');

  if (NUMERIC_CLAIM.test(content)) {
    issues.push('Remove statistics or numeric claims — keep the argument qualitative.');
  }

  if (/https?:\/\/|www\./i.test(content)) {
    issues.push('Remove URLs from the post — attribution belongs in the email briefing.');
  }

  const source = topic.source.trim();
  if (source && source.length > 3 && !GENERIC_SOURCES.has(source.toLowerCase()) && lower.includes(source.toLowerCase())) {
    issues.push(`Do not name the source (${source}) in the post.`);
  }

  if (!/\b(?:but|however|though|although|risk|trade-?off|caveat|limit(?:s|ed)?)\b/i.test(content)) {
    issues.push('Include one honest caveat or trade-off.');
  }

  for (const phrase of BANNED_PHRASES) {
    if (lower.includes(phrase)) issues.push(`Remove cliché: "${phrase}".`);
  }

  const hashtags = content.match(/(?:^|\s)#[A-Za-z][\w-]*/g) ?? [];
  if (hashtags.length > 3) issues.push(`Too many hashtags (${hashtags.length}; max 3).`);

  if (/\p{Extended_Pictographic}/u.test(content)) {
    issues.push('Remove emojis — this post works without them.');
  }

  return issues;
}
