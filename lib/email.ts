import nodemailer from 'nodemailer';
import { LINKEDIN_AUTHOR_PROFILE } from './content-dna';
import type { Draft, Topic } from './db';
import { baseUrl, env } from './env';

function transporter() {
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: env('GMAIL_USER'),
      pass: env('GMAIL_APP_PASSWORD'),
    },
  });
}

async function send(subject: string, html: string, text?: string) {
  await transporter().sendMail({
    from: `"The AI Delivery Signal" <${env('GMAIL_USER')}>`,
    to: env('EMAIL_TO', env('GMAIL_USER')),
    subject,
    html,
    ...(text ? { text } : {}),
  });
}

const shell = (title: string, body: string) => `
<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f2937">
  <h2 style="margin:0 0 16px;font-size:18px">${title}</h2>
  ${body}
  <p style="color:#9ca3af;font-size:12px;margin-top:32px">The AI Delivery Signal · Vercel · replies to this email are not monitored</p>
</div>`;

/**
 * Table-based button for email clients that ignore styled inline anchors
 * (Outlook's Word renderer, some mobile clients). `bgcolor` is the fallback
 * when CSS backgrounds are stripped.
 */
const btn = (href: string, label: string, bg: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="display:inline-block;margin:4px 6px 4px 0;border-collapse:separate"><tr><td align="center" bgcolor="${bg}" style="border-radius:8px;background-color:${bg}"><a href="${href}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 20px;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;background-color:${bg}">${label}</a></td></tr></table>`;

/** Plain-text action list so the links survive even when HTML buttons don't render. */
function textActions(links: { approve: string; pick2?: string; pick3?: string; revise: string }): string {
  return [
    `Approve & Post: ${links.approve}`,
    links.pick2 ? `Review #2 instead: ${links.pick2}` : '',
    links.pick3 ? `Review #3 instead: ${links.pick3}` : '',
    `Give feedback / pick another topic: ${links.revise}`,
  ]
    .filter(Boolean)
    .join('\n');
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function topicCard(t: Topic, i: number, drafted: boolean): string {
  const facts = t.facts?.length
    ? `<ul style="margin:6px 0 0;padding-left:18px;color:#374151;font-size:13px">${t.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`
    : '';
  const meta = [t.publishedAt, t.confidence ? `${t.confidence} confidence` : '']
    .filter((v): v is string => Boolean(v))
    .map(esc)
    .join(' · ');
  const source = t.sourceUrl
    ? `<a href="${esc(t.sourceUrl)}" style="color:#2563eb">${esc(t.source || 'Source')}</a>`
    : esc(t.source || '');
  return `<li style="margin-bottom:12px">
    <strong>#${i + 1} ${esc(t.title)}</strong>${drafted ? ' <em>(drafted)</em>' : ''}
    <div style="color:#6b7280;font-size:12px;margin-top:2px">${source}${meta ? ` · ${meta}` : ''}${t.sourceVerified ? ' · verified' : ''}</div>
    <div style="color:#374151;font-size:13px;margin-top:4px">${esc(t.why)}</div>
    ${t.angle ? `<div style="font-size:13px;margin-top:4px"><strong>Angle:</strong> ${esc(t.angle)}</div>` : ''}
    ${facts}
    ${t.deliveryImpact ? `<div style="font-size:13px;margin-top:4px"><strong>Delivery impact:</strong> ${esc(t.deliveryImpact)}</div>` : ''}
    ${t.roiAngle ? `<div style="font-size:13px;margin-top:2px"><strong>ROI lens:</strong> ${esc(t.roiAngle)}</div>` : ''}
    ${t.bottleneck ? `<div style="font-size:13px;margin-top:2px"><strong>Bottleneck:</strong> ${esc(t.bottleneck)}</div>` : ''}
    ${t.myRead ? `<div style="font-size:13px;margin-top:2px;color:#6b7280"><strong>My read:</strong> ${esc(t.myRead)}</div>` : ''}
    ${t.corroboratingSource ? `<div style="font-size:12px;margin-top:2px;color:#6b7280"><strong>Cross-check:</strong> ${esc(t.corroboratingSource)}${t.corroboratingUrl ? ` — <a href="${esc(t.corroboratingUrl)}" style="color:#2563eb">link</a>` : ''}</div>` : ''}
  </li>`;
}

/** Weekly email: AI signal briefing + 1 ready draft + action buttons. */
export async function sendDraftEmail(
  draft: Draft,
  links: { approve: string; pick2?: string; pick3?: string; feedback: string; revise: string },
): Promise<void> {
  const primary = draft.topics[0];
  const topicsList = draft.topics.map((t, i) => topicCard(t, i, i === 0)).join('');
  const dryRunNote = process.env.DRY_RUN !== 'false';

  const text = [
    'The AI Delivery Signal — weekly briefing',
    '',
    `Signal: ${draft.chosen_topic}`,
    primary?.source ? `Source: ${primary.source}${primary.publishedAt ? ` (${primary.publishedAt})` : ''}` : '',
    primary?.sourceUrl ?? '',
    primary?.confidence ? `Confidence: ${primary.confidence}` : '',
    primary?.corroboratingSource ? `Cross-check: ${primary.corroboratingSource}${primary.corroboratingUrl ? ` — ${primary.corroboratingUrl}` : ''}` : '',
    '',
    primary?.facts?.length ? 'Confirmed facts:\n' + primary.facts.map((f) => `- ${f}`).join('\n') : '',
    primary?.deliveryImpact ? `Delivery impact: ${primary.deliveryImpact}` : '',
    primary?.roiAngle ? `ROI lens: ${primary.roiAngle}` : '',
    primary?.bottleneck ? `Bottleneck: ${primary.bottleneck}` : '',
    primary?.myRead ? `My read: ${primary.myRead}` : '',
    '',
    'Draft post:',
    draft.content,
    '',
    'Candidates:',
    ...draft.topics.map((t, i) => `#${i + 1} ${t.title}${i === 0 ? ' (drafted)' : ''}\n   ${t.why}${t.sourceUrl ? `\n   ${t.sourceUrl}` : ''}`),
    '',
    'Approve, swap topic, or tell me what to change (links expire in 7 days):',
    textActions(links),
    dryRunNote ? '\nDRY-RUN mode is ON — approving will simulate the post, not publish it.' : '',
  ].join('\n');

  await send(
    `⚡ The AI Delivery Signal — ${draft.chosen_topic}`,
    shell(
      'The AI Delivery Signal',
      `
      <p style="font-size:14px;color:#4b5563;margin:0 0 16px">One current AI signal, translated into delivery and ROI implications for heads of engineering. Source stays in this briefing; the draft post stays qualitative.</p>

      <h3 style="font-size:15px;margin:20px 0 8px;color:#374151">📡 This week’s signal</h3>
      <ul style="padding-left:18px;margin:0 0 8px">${topicsList}</ul>

      <h3 style="font-size:15px;margin:20px 0 8px;color:#374151">✍️ Draft post</h3>
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px;white-space:pre-wrap;font-size:14px;line-height:1.5">${esc(draft.content)}</div>

      <p style="font-size:13px;color:#6b7280;margin:16px 0 4px">Approve, swap topic, or tell me what to change (links expire in 7 days):</p>
      ${btn(links.approve, '✅ Review & approve', '#16a34a')}
      ${links.pick2 ? btn(links.pick2, '🔄 Review #2 instead', '#2563eb') : ''}
      ${links.pick3 ? btn(links.pick3, '🔄 Review #3 instead', '#2563eb') : ''}
      ${reviseHint(links.revise)}
      ${dryRunNote ? '<p style="background:#fef3c7;border:1px solid #fcd34d;border-radius:6px;padding:8px 12px;font-size:13px;margin-top:12px">🧪 <strong>DRY-RUN mode is ON</strong> — approving will simulate the post, not publish it. Set <code>DRY_RUN=false</code> in Vercel to go live.</p>' : ''}
      `,
    ),
    text,
  );
}

/**
 * Revision card shared by the draft and revision emails. It is real guidance, not just
 * decoration: the revision prompt instructs the model to treat the author's notes as
 * direction, so telling them what works makes the rewrite land closer to intent.
 */
function reviseHint(href: string): string {
  return `<div style="margin-top:16px;border:1px solid #e5e7eb;border-left:3px solid #6b7280;border-radius:8px;padding:14px 16px;background:#ffffff">
        <p style="margin:0 0 6px;font-size:14px;font-weight:600">✏️ Want it changed? Open the Review Studio</p>
        <p style="margin:0 0 8px;font-size:13px;color:#6b7280">Rewrite with quick fixes, pin sentences worth keeping, pick another topic, or decline the week — then approve when it's right.</p>
        <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;color:#4b5563">
          <li>What to sharpen — too long, wrong angle, too much hype</li>
          <li>The delivery consequence or bottleneck to emphasize</li>
          <li>The takeaway you want readers to act on</li>
          <li>Ask for a completely different signal — e.g. “write about AI review capacity instead”</li>
        </ul>
        ${btn(href, '✏️ Open review page', '#6b7280')}
      </div>`;
}

export async function sendConfirmationEmail(draft: Draft, dryRun: boolean): Promise<void> {
  await send(
    dryRun ? '🧪 Dry-run complete (nothing published)' : '✅ Your LinkedIn post is live',
    shell(
      dryRun ? 'Dry run succeeded' : 'Published to LinkedIn',
      `<p>${dryRun ? 'DRY-RUN mode: the pipeline approved and “posted” <strong>without</strong> calling LinkedIn.' : 'Your draft was posted to your LinkedIn feed.'}</p>
       <blockquote style="border-left:3px solid #d1d5db;padding-left:12px;color:#4b5563;white-space:pre-wrap;font-size:14px">${esc(draft.content)}</blockquote>`,
    ),
  );
}

export async function sendFeedbackAckEmail(
  draft: Draft,
  links: { approve: string; revise: string; pick2?: string; pick3?: string },
): Promise<void> {
  const primary = draft.topics[0];
  const text = [
    'The AI Delivery Signal — revised draft',
    '',
    `Signal: ${draft.chosen_topic}`,
    primary?.source ? `Source: ${primary.source}${primary.publishedAt ? ` (${primary.publishedAt})` : ''}` : '',
    primary?.sourceUrl ?? '',
    primary?.confidence ? `Confidence: ${primary.confidence}` : '',
    primary?.corroboratingSource ? `Cross-check: ${primary.corroboratingSource}${primary.corroboratingUrl ? ` — ${primary.corroboratingUrl}` : ''}` : '',
    primary?.facts?.length ? 'Confirmed facts:\n' + primary.facts.map((f) => `- ${f}`).join('\n') : '',
    primary?.deliveryImpact ? `Delivery impact: ${primary.deliveryImpact}` : '',
    primary?.roiAngle ? `ROI lens: ${primary.roiAngle}` : '',
    primary?.bottleneck ? `Bottleneck: ${primary.bottleneck}` : '',
    primary?.myRead ? `My read: ${primary.myRead}` : '',
    '',
    'Revised post:',
    draft.content,
    '',
    'Nothing is posted until you approve this version — the older email’s buttons are stale.',
    textActions(links),
    process.env.DRY_RUN !== 'false' ? '\nDRY-RUN mode is ON — approving will simulate the post, not publish it.' : '',
  ].join('\n');

  await send('⚡ The AI Delivery Signal — revised draft', shell(
    'The AI Delivery Signal — revised draft',
    `<p style="font-size:14px;color:#4b5563;margin:0 0 12px">Rewritten to match your notes. Nothing is posted until you approve this version — the older email’s buttons are stale.</p>
     ${primary ? `<h3 style="font-size:15px;margin:20px 0 8px;color:#374151">📡 This week’s signal</h3><ul style="padding-left:18px;margin:0 0 8px">${topicCard(primary, 0, true)}</ul>` : ''}
     <h3 style="font-size:15px;margin:20px 0 8px;color:#374151">✍️ Revised post</h3>
     <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px;white-space:pre-wrap;font-size:14px;line-height:1.5">${esc(draft.content)}</div>
     <p style="margin-top:16px">${btn(links.approve, '✅ Review & approve', '#16a34a')}${links.pick2 ? btn(links.pick2, '🔄 Review #2 instead', '#2563eb') : ''}${links.pick3 ? btn(links.pick3, '🔄 Review #3 instead', '#2563eb') : ''}${btn(links.revise, '✏️ Give feedback again', '#6b7280')}</p>
     ${process.env.DRY_RUN !== 'false' ? '<p style="background:#fef3c7;border:1px solid #fcd34d;border-radius:6px;padding:8px 12px;font-size:13px;margin-top:12px">🧪 <strong>DRY-RUN mode is ON</strong> — approving will simulate the post, not publish it.</p>' : ''}`,
    ),
    text,
  );
}

export async function sendExpiryEmail(draft: Draft): Promise<void> {
  await send('⏰ Draft expired — no action taken', shell(
    'Your draft expired without approval',
    `<p>The draft for <strong>${esc(draft.chosen_topic)}</strong> was never approved and has been marked expired. Nothing was posted. Run the next Monday cycle for a fresh draft.</p>`,
  ));
}

export async function sendAlertEmail(subject: string, error: unknown): Promise<void> {
  const msg = error instanceof Error ? `${error.message}\n\n${error.stack ?? ''}` : String(error);
  await send(
    `⚠️ AI Delivery Signal: ${subject}`,
    shell('Pipeline alert', `<pre style="background:#fee2e2;border:1px solid #fecaca;border-radius:8px;padding:12px;white-space:pre-wrap;font-size:13px;overflow-x:auto">${esc(msg)}</pre>`),
  ).catch((e) => console.error('alert email failed:', e));
}

export async function sendTokenExpiryWarning(daysLeft: number): Promise<void> {
  await send('🔑 LinkedIn token expiring — re-auth needed', shell(
    'LinkedIn access token expiring soon',
    `<p>Your LinkedIn token expires in <strong>${daysLeft} days</strong>. Re-authorize to avoid missed posts:</p>
     <p>${btn(`${baseUrl()}/api/oauth/start`, '🔑 Re-connect LinkedIn', '#2563eb')}</p>`,
  ));
}

/** Signed action links for one draft version. */
export async function buildLinks(draft: Draft, tokens: { approve: string; feedback: string; revise?: string }) {
  const base = baseUrl();
  // Older callers (and already-sent emails) only carry a `feedback` token; the
  // feedback page checks its own 'feedback' action, so reusing it degrades safely.
  const revise = tokens.revise ?? tokens.feedback;
  return {
    // Both open a confirmation/review page instead of mutating on GET —
    // email link scanners prefetch GET URLs.
    approve: `${base}/approve?token=${tokens.approve}`,
    pick2: draft.topics.length >= 2 ? `${base}/feedback?token=${tokens.feedback}&n=2` : undefined,
    pick3: draft.topics.length >= 3 ? `${base}/feedback?token=${tokens.feedback}&n=3` : undefined,
    feedback: `${base}/feedback?token=${tokens.feedback}`,
    revise: `${base}/feedback?token=${revise}`,
  };
}

export const signOff = `${LINKEDIN_AUTHOR_PROFILE.author.name} — ${LINKEDIN_AUTHOR_PROFILE.author.role}`;
