import { env } from './env';

export interface SearchHit { title: string; url: string; snippet: string; }

interface TavilyResult { title?: string; url?: string; content?: string; }

const DAY_MS = 86_400_000;

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function withinDays(dateStr: string, days: number): boolean {
  const t = Date.parse(dateStr);
  if (!Number.isFinite(t)) return false;
  return Date.now() - t <= days * DAY_MS;
}

function dedupeAndSlice(hits: SearchHit[], maxResults: number): SearchHit[] {
  const seen = new Set<string>();
  const out: SearchHit[] = [];
  for (const h of hits) {
    if (!h.url || !h.title) continue;
    const key = h.url.replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(h);
    if (out.length >= maxResults) break;
  }
  return out;
}

/** Free, keyless current-news source: Google News RSS search. */
async function googleNewsRss(query: string, maxResults: number, days: number): Promise<SearchHit[]> {
  const q = encodeURIComponent(`${query} when:${Math.min(days, 30)}d`);
  const url = `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AIDeliverySignal/1.0)' } });
  if (!res.ok) throw new Error(`Google News RSS ${res.status}`);
  const xml = await res.text();
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
  const hits: SearchHit[] = [];
  for (const item of items) {
    const title = decodeXml(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const link = decodeXml(item.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '');
    const pubDate = decodeXml(item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? '');
    const description = decodeXml(item.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? '');
    const source = decodeXml(item.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? '');
    if (!title || !link || !withinDays(pubDate, days)) continue;
    const date = new Date(pubDate).toISOString().slice(0, 10);
    hits.push({
      title,
      url: link,
      snippet: `${source ? `${source} · ` : ''}${date}${description ? ` — ${description.slice(0, 320)}` : ''}`,
    });
    if (hits.length >= maxResults * 2) break;
  }
  return hits;
}

/** Free, keyless tech signal: Hacker News (Algolia API). */
async function hackerNews(query: string, maxResults: number, days: number): Promise<SearchHit[]> {
  const cutoff = Math.floor((Date.now() - days * DAY_MS) / 1000);
  const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(query)}&tags=story&numericFilters=created_at_i>${cutoff}&hitsPerPage=${Math.min(maxResults * 2, 25)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HN Algolia ${res.status}`);
  const data = (await res.json()) as {
    hits?: Array<{ title?: string; url?: string; objectID?: string; created_at?: string; points?: number; num_comments?: number }>;
  };
  return (data.hits ?? [])
    .map((h): SearchHit | null => {
      if (!h.title) return null;
      const link = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
      const date = h.created_at ? new Date(h.created_at).toISOString().slice(0, 10) : '';
      return {
        title: h.title,
        url: link,
        snippet: `Hacker News · ${date} · ${h.points ?? 0} points, ${h.num_comments ?? 0} comments`,
      };
    })
    .filter((h): h is SearchHit => Boolean(h));
}

export async function webSearch(query: string, maxResults = 5, days = 7): Promise<SearchHit[]> {
  const tasks: Array<Promise<SearchHit[]>> = [googleNewsRss(query, maxResults, days), hackerNews(query, maxResults, days)];

  // Tavily is optional: free-tier credits are used when a key is present, but
  // the pipeline never depends on a paid search plan.
  if (process.env.TAVILY_API_KEY) tasks.push(searchViaHttp(query, Math.min(maxResults, 5), days));
  else if (process.env.TAVILY_MCP_URL) {
    tasks.push(searchViaMcp(query, Math.min(maxResults, 5), days).catch(() => []));
  }

  const settled = await Promise.allSettled(tasks);
  const hits: SearchHit[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled') hits.push(...s.value);
    else console.warn('[search] source failed:', s.reason instanceof Error ? s.reason.message : String(s.reason));
  }
  if (!hits.length) throw new Error('All free web search sources failed');
  return dedupeAndSlice(hits, maxResults);
}

async function searchViaHttp(query: string, maxResults: number, days: number): Promise<SearchHit[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env('TAVILY_API_KEY')}` },
    body: JSON.stringify({ query, max_results: maxResults, search_depth: 'basic', topic: 'news', days }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const data = (await res.json()) as { results?: TavilyResult[] };
  return (data.results ?? []).map((r) => ({ title: r.title ?? '', url: r.url ?? '', snippet: r.content ?? '' }));
}

async function searchViaMcp(query: string, maxResults: number, days: number): Promise<SearchHit[]> {
  try {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const transport = new StreamableHTTPClientTransport(new URL(process.env.TAVILY_MCP_URL!));
    const client = new Client({ name: 'agile-post-scout', version: '1.0.0' });
    try {
      await client.connect(transport);
      const out = (await client.callTool({
        name: 'tavily_search',
        arguments: { query, max_results: maxResults, topic: 'news', days },
      })) as unknown as { content?: Array<{ type?: string; text?: string }> };
      const text = out?.content?.find((b) => b.type === 'text')?.text ?? '[]';
      const parsed = JSON.parse(text) as { results?: TavilyResult[] };
      return (parsed.results ?? []).map((r) => ({ title: r.title ?? '', url: r.url ?? '', snippet: r.content ?? '' }));
    } finally { await client.close().catch(()=>{}); }
  } catch (e) {
    console.warn('MCP import/transport issue, using HTTP:', e);
    return await searchViaHttp(query, maxResults, days);
  }
}
