import type { Topic } from './db';

/**
 * Zero-cost research enrichment: fetch the source article directly and pull
 * readable evidence from it. No paid reader/search API involved.
 */

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function meta(html: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeEntities(m[1]).trim();
  }
  return '';
}

function stripChrome(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(nav|header|footer|aside|form|iframe)[\s\S]*?<\/\1>/gi, ' ');
}

function mainText(html: string): string {
  const cleaned = stripChrome(html);
  const article = cleaned.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? cleaned.match(/<main[\s\S]*?<\/main>/i)?.[0] ?? cleaned;
  const blocks: string[] = [];
  const re = /<(p|h2|h3|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(article)) && blocks.length < 40) {
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (text.length >= 50) blocks.push(text);
  }
  const joined = blocks.join('\n').trim();
  if (joined.length >= 200) return joined;
  // Fallback: strip everything and keep paragraph-ish text
  return decodeEntities(article.replace(/<[^>]+>/g, '\n')).replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
}

export interface ArticleResearch {
  url: string;
  title: string;
  siteName: string;
  publishedAt?: string;
  description: string;
  text: string;
}

export async function fetchArticleResearch(url: string): Promise<ArticleResearch | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AIDeliverySignal/1.0; +https://example.invalid)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml/i.test(type)) return null;
    const html = (await res.text()).slice(0, 400_000);
    const title =
      meta(html, [/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i, /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i, /<title[^>]*>([\s\S]*?)<\/title>/i]) ||
      '';
    const description = meta(html, [
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i,
    ]).slice(0, 400);
    const publishedAt = meta(html, [
      /<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+name=["']date["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+itemprop=["']datePublished["'][^>]+content=["']([^"']+)["']/i,
      /<time[^>]+datetime=["']([^"']+)["']/i,
    ]);
    const siteName = meta(html, [/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i]);
    const text = mainText(html).slice(0, 5000);
    if (!title && text.length < 200) return null;
    return { url, title: title.slice(0, 200), siteName, publishedAt: publishedAt || undefined, description, text };
  } catch (e) {
    console.warn('[research] fetch failed:', url, e instanceof Error ? e.message : String(e));
    return null;
  }
}

/**
 * Attaches the article text to the topic and marks whether the source URL
 * resolves. Returns a new topic; never throws.
 */
export async function enrichTopic(topic: Topic): Promise<Topic> {
  if (!topic.sourceUrl) return topic;
  const research = await fetchArticleResearch(topic.sourceUrl);
  if (!research) return { ...topic, sourceVerified: false };
  const header = [research.siteName, research.publishedAt, research.description].filter(Boolean).join(' · ');
  return {
    ...topic,
    sourceVerified: true,
    research: `${header}\n\n${research.text}`.trim().slice(0, 5000),
  };
}
