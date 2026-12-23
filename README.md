# The AI Delivery Signal — Weekly Content Agent on Vercel

A small Next.js app that finds current AI news with real project-delivery and ROI consequences, writes a qualitative exec-focused LinkedIn draft, emails the signal briefing with one-tap buttons, and — only after you tap "Approve" — posts to LinkedIn. Runs on Vercel Cron.

Each weekly email contains three AI news candidates (strongest drafted), the source card, confirmed facts vs the author's read, delivery impact, ROI lens, the bottleneck the story exposes, and the draft post. Source attribution stays in the email; the post itself stays qualitative with no invented statistics.

## Quick start (local)
1. `npm install`
2. `cp .env.example .env.local` and fill values (see Phase 0 below)
3. Run DB schema: `psql "$DATABASE_URL" -f db/schema.sql` (Neon SQL editor works too)
4. `npm run dev` — test `/api/weekly` locally? Prefer dry-run (`DRY_RUN=true`)

## Phase 0 (one-time)
- **Gmail App Password** (2FA enabled): Google Account → Security → App passwords → generate for "Mail"
- **LinkedIn Developer App**: https://developer.linkedin.com/apps — add product "Sign In with LinkedIn using OpenID Connect" and (later) permissions to share; capture client ID/secret
- **Tavily API key**: https://tavily.com (free tier)
- **LLM API key**: OpenAI/OpenRouter/Groq/DeepSeek etc (OpenAI-compatible)
- **Neon Postgres**: via Vercel Marketplace or https://neon.tech (free)
- Set `DATABASE_URL`, `LLM_API_KEY`, `TAVILY_API_KEY`, `GMAIL_*`, `LINKEDIN_*`, `TOKEN_SECRET`, `CRON_SECRET`, `DASHBOARD_*`, `BASE_URL`

## Dashboard auth
`/dashboard` is protected by Basic Auth (`DASHBOARD_USER` / `DASHBOARD_PASSWORD`). For single-user setups, set `DASHBOARD_AUTO_LOGIN=true` to mint a session cookie on first visit and skip the browser login prompt. Rotating `DASHBOARD_PASSWORD` invalidates existing sessions.

## OAuth re-auth
Go to `/api/oauth/start` to connect/re-connect LinkedIn. The callback persists tokens and Person URN.

## Content DNA
Edit `lib/content-dna.ts` to adjust voice, beliefs, pillars and proof points. The writer is intentionally qualitative: no invented metrics, no source names in the post, and one honest caveat per post. Add real AI/delivery examples to `experienceBank` when you have them.

The weekly flow lives in `lib/scout.ts` (AI news candidates), `lib/writer.ts` (signal → delivery → ROI → bottleneck → leader move), `lib/quality.ts` (pre-send checks), and `lib/email.ts` (source-card briefing).

## Review Studio (dashboard)
Open any draft from `/dashboard` → **Open in Review Studio**, or use the review link in the email (signed, 7-day token).
- LinkedIn-style preview with manual inline edit and word count.
- **Why this topic** panel: angle, source (verified), facts vs. interpretation, research excerpt, pre-send checks.
- **Ask for a rewrite**: quick-fix chips (shorter, stronger hook, more contrarian…), "what's wrong?" chips, select text to pin sentences you want kept, optional "remember this preference" (saved to `style_memory` and applied to future drafts).
- **Another topic**: the 3 scouted candidates, or fetch 3 fresh ones with an optional direction.
- **Decline**: reason picker + optional remembered preference; archives the draft and stops reminders. Nothing is posted.
- **Versions**: every rewrite/edit is snapshotted in `draft_versions` — compare, restore, or undo.
- Approvals are explicit: email approve links open `/approve` (a confirmation page) and only post on a confirm click.

## Free-tier configuration (no paid subscriptions)
- **Search** uses Google News RSS + Hacker News (free, keyless) first; `TAVILY_API_KEY` is optional (free credits used when set).
- **Research** fetches the source article directly (free) and attaches an evidence excerpt for the writer.
- **Models**: set `WRITER_MODEL` / `CRITIC_MODEL` to the strongest free model you have and `SCOUT_MODEL` to the fast one. Add `LLM_CHAIN` (e.g. `google:gemini-flash-latest;groq:llama-3.3-70b-versatile`) for automatic fallback when a free tier rate-limits. See `.env.example`.
- **DB migration**: if you already ran the old schema, re-run `db/schema.sql` (adds `draft_versions` and `style_memory`, both `CREATE TABLE IF NOT EXISTS`).

## Go live
1. Link GitHub repo to Vercel, set all env vars
2. Deploy with `DRY_RUN=true`; test end-to-end (weekly + approve in dry-run)
3. Flip `DRY_RUN=false` — done
