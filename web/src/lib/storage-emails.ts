import type { Email } from './email.ts';
import { formatBytes, KEY_ACCESS, type KeyAccess } from './quota.ts';

/** Choices for the storage warning; null means no warning. The "full" email cannot be turned off. */
export const WARN_PERCENTS = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95] as const;
/** A warning is sent again only after usage has dropped this many points below the threshold. */
export const REARM_POINTS = 10;
/** The "full" email is sent at most this often, even if uploads keep alternating between working and refused. */
export const FULL_EMAIL_GAP_MS = 24 * 3600_000;
/** An access key's "expires soon" email goes out this long before it expires. */
export const EXPIRY_NOTICE_MS = 7 * 24 * 3600_000;

export const usedPercent = (usedBytes: number, quota: number) => Math.floor((usedBytes / quota) * 100);

/**
 * What a new usage measurement means for the warning: send it (usage reached the threshold and no
 * warning is outstanding), re-arm it (usage dropped REARM_POINTS below the threshold, or warnings
 * were turned off), or nothing.
 */
export function usageWarningStep({ usedBytes, quota, percent, warned }: { usedBytes: number; quota: number; percent: number | null; warned: boolean }): 'send' | 'rearm' | null {
  if (percent === null) return warned ? 'rearm' : null;
  const used = (usedBytes / quota) * 100;
  if (!warned) return used >= percent ? 'send' : null;
  return used < percent - REARM_POINTS ? 'rearm' : null;
}

// ---- Wording, editable in the admin panel. The layout around it stays in code. ----

/** The words of one email. `body` is plain text; a blank line starts a new paragraph. */
export type EmailCopy = { subject: string; heading: string; body: string; button: string; footer: string };
export const COPY_FIELDS = ['subject', 'heading', 'body', 'button', 'footer'] as const;
export const COPY_MAX = { subject: 200, heading: 200, body: 4000, button: 60, footer: 600 } as const;

export const EMAIL_KINDS = {
  usage_warning: {
    name: 'Storage warning',
    when: 'Storage passes the threshold the person chose (80% unless changed). Sent again only after usage drops 10 points below it.',
    placeholders: { used_percent: 'Share of storage used, e.g. 82', used: 'Space used, e.g. 8.2 GB', quota: 'Storage size, e.g. 10 GB', free: 'Space left', threshold: 'The threshold, e.g. 80' },
    defaults: {
      subject: 'Your harbr.one storage is {used_percent}% full',
      heading: 'Your storage is {used_percent}% full',
      body: 'When your storage is full, new uploads are refused and your backups stop. Delete old backups you no longer need, or add storage.',
      button: 'Add storage',
      footer: 'You get this email once each time your storage passes {threshold}%. You can change or turn it off on your Storage page.',
    },
  },
  storage_full: {
    name: 'Storage full',
    when: 'An upload is refused because it does not fit. Sent again only after an upload has worked since, and at most once a day.',
    placeholders: { used_percent: 'Share of storage used', used: 'Space used', quota: 'Storage size', free: 'Space left' },
    defaults: {
      subject: 'Your harbr.one storage is full: uploads are being refused',
      heading: 'Your storage is full',
      body: 'An upload was just refused because it did not fit. Until you make room, new backups will fail.\n\nDelete old backups you no longer need, or add storage.',
      button: 'Add storage',
      footer: 'You get this email when an upload is refused for lack of space, and again only after uploads have worked since.',
    },
  },
  key_expiry: {
    name: 'Access key expiring',
    when: 'An active access key expires in 7 days. Sent once per key.',
    placeholders: { key_label: 'The key’s label, e.g. my-server', key_id: 'The access key ID', expires: 'Date and time it expires, in UTC', expires_date: 'Date it expires, e.g. 2026-12-25' },
    defaults: {
      subject: 'Your harbr.one access key "{key_label}" expires on {expires_date}',
      heading: 'An access key expires soon',
      body: 'After {expires}, apps using this key can no longer upload or read, so their backups will fail. Create a new key and put it in your backup app before then.',
      button: 'Create a new key',
      footer: 'You get this email once for each access key, 7 days before it expires.',
    },
  },
  key_created: {
    name: 'Access key created',
    when: 'Someone signed in to the account creates an access key. Sent for every new key, so one made without the owner knowing is noticed.',
    placeholders: { key_label: 'The key’s label', key_id: 'The access key ID', access: 'What it may do, e.g. Read and write', created: 'Date and time it was created, in UTC' },
    defaults: {
      subject: 'A new harbr.one access key was created: "{key_label}"',
      heading: 'A new access key was created',
      body: 'If you made this key, there is nothing to do.\n\nIf you did not, revoke it now and sign out of harbr.one everywhere: anyone holding it can reach your backups.',
      button: 'Review your keys',
      footer: 'You get this email for every access key created on your account.',
    },
  },
  invite: {
    name: 'Invite from the waitlist',
    when: 'An admin invites someone from the waitlist. One per person.',
    placeholders: { code: 'Their invite code, e.g. ABCD-EFGH-JKLM' },
    defaults: {
      subject: 'Your harbr.one invite is here',
      heading: 'Your invite is here',
      body: 'Thanks for waiting. Your invite code gives you 1 GB of backup storage, free.\n\nSign in to harbr.one, then enter the code when you are asked for it. It works once.',
      button: 'Sign in to harbr.one',
      footer: 'You get this email because you joined the harbr.one waitlist.',
    },
  },
} satisfies Record<string, { name: string; when: string; placeholders: Record<string, string>; defaults: EmailCopy }>;
export type EmailKind = keyof typeof EMAIL_KINDS;
export const isEmailKind = (k: string): k is EmailKind => Object.hasOwn(EMAIL_KINDS, k);

/** Replaces each {name} with its value; unknown names stay as typed, so a typo is visible in the preview. */
export const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{([a-z_]+)\}/g, (m, name: string) => (Object.hasOwn(values, name) ? values[name] : m));

// ---- Layout. Tables and inline styles, because that is what email clients render alike; the logo
// is the site's PNG, as many clients drop inline SVG. ----
const C = { paper: '#F5F5F1', card: '#FFFFFF', line: '#DDDED8', ink: '#10161C', muted: '#4A5359', accent: '#F5B301', link: '#7A5200' };
const FONT = "'IBM Plex Sans', -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const para = (html: string, style = '') => `<p style="margin:0 0 16px;font:15px/1.6 ${FONT};color:${C.ink};${style}">${html}</p>`;
const paragraphs = (text: string) => text.split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).map((t) => para(escapeHtml(t).replace(/\n/g, '<br>'))).join('');
const button = (href: string, label: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:6px;background:${C.accent}">` +
  `<a href="${href}" style="display:inline-block;padding:12px 20px;font:600 15px ${FONT};color:${C.ink};text-decoration:none;border-radius:6px">${escapeHtml(label)}</a></td></tr></table>`;
/** A usage bar: the used share in the accent colour, the rest in the line colour. */
const meter = (percent: number, caption: string) => {
  const used = Math.max(1, Math.min(100, percent));
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px"><tr>` +
    `<td width="${used}%" style="height:10px;background:${C.accent};font-size:0;line-height:0">&nbsp;</td>` +
    (used < 100 ? `<td style="height:10px;background:${C.line};font-size:0;line-height:0">&nbsp;</td>` : '') + `</tr></table>` +
    para(escapeHtml(caption), `font-size:13px;color:${C.muted};margin-bottom:20px`);
};
const facts = (rows: [string, string][]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid ${C.line};border-radius:8px;background:#FBFBF9">` +
  rows.map(([k, v], i) => { const top = i ? `border-top:1px solid ${C.line};` : '';
    return `<tr><td style="padding:12px 16px;${top}font:13px ${FONT};color:${C.muted};width:110px;vertical-align:top">${k}</td>` +
      `<td style="padding:12px 16px;${top}font:14px ${MONO};color:${C.ink};word-break:break-all">${escapeHtml(v)}</td></tr>`; }).join('') + `</table>`;

function layout({ site, preheader, heading, top, body, cta, link, footer }: {
  site: string; preheader: string; heading: string; top: string; body: string; cta: { href: string; label: string }; link?: { href: string; label: string }; footer: string;
}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;padding:0;background:${C.paper}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 20px"><a href="${site}/" style="text-decoration:none;color:${C.ink}"><img src="${site}/brand/harbr-icon-192.png" width="28" height="28" alt="" style="vertical-align:middle;border:0"><span style="vertical-align:middle;margin-left:10px;font:600 20px ${FONT};letter-spacing:-0.01em;color:${C.ink}">harbr.one</span></a></td></tr>
<tr><td style="background:${C.card};border:1px solid ${C.line};border-top:4px solid ${C.accent};border-radius:8px;padding:32px">
<h1 style="margin:0 0 20px;font:600 22px/1.3 ${FONT};letter-spacing:-0.01em;color:${C.ink}">${escapeHtml(heading)}</h1>
${top}${paragraphs(body)}${button(cta.href, cta.label)}${link ? para(`<a href="${link.href}" style="color:${C.link}">${link.label}</a>`, 'margin:0') : ''}
</td></tr>
<tr><td style="padding:20px 4px 0;font:13px/1.6 ${FONT};color:${C.muted}">${escapeHtml(footer)}<br>harbr.one · Simple, low-cost backup storage · This address does not receive replies.</td></tr>
</table></td></tr></table></body></html>`;
}

/** The plain-text version: the same words, with links written out. */
function plain({ heading, top, body, cta, link, footer }: { heading: string; top: string; body: string; cta: { href: string; label: string }; link?: { href: string; label: string }; footer: string }) {
  return [heading, top, body.trim(), `${cta.label}: ${cta.href}`, link && `${link.label}: ${link.href}`, `--\n${footer}\nharbr.one · This address does not receive replies.`]
    .filter(Boolean).join('\n\n');
}

/** Facts each kind of email is built from. */
export type EmailFacts =
  | { kind: 'usage_warning'; usedBytes: number; quota: number; threshold: number }
  | { kind: 'storage_full'; usedBytes: number; quota: number }
  | { kind: 'key_expiry'; label: string; id: string; expiresAt: Date }
  | { kind: 'key_created'; label: string; id: string; access: KeyAccess; createdAt: Date }
  | { kind: 'invite'; code: string };

const utc = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** Builds an email from its wording (the admin's, or the defaults) and the facts of this occasion. */
export function renderEmail(to: string, facts_: EmailFacts, copy: EmailCopy, site: string): Email {
  let values: Record<string, string>, top: string, topText: string, cta: { href: string; label: string }, link: { href: string; label: string } | undefined;
  if (facts_.kind === 'invite') {
    values = { code: facts_.code };
    top = facts([['Invite code', facts_.code]]);
    topText = `Invite code: ${facts_.code}`;
    cta = { href: `${site}/`, label: fill(copy.button, values) };
  } else if (facts_.kind === 'key_created') {
    const { label, id, access, createdAt } = facts_;
    values = { key_label: label, key_id: id, access: KEY_ACCESS[access], created: utc(createdAt) };
    top = facts([['Key', label], ['Access key ID', id], ['Access', values.access], ['Created', values.created]]);
    topText = `Key: ${label}\nAccess key ID: ${id}\nAccess: ${values.access}\nCreated: ${values.created}`;
    cta = { href: `${site}/keys`, label: fill(copy.button, values) };
  } else if (facts_.kind === 'key_expiry') {
    const { label, id, expiresAt } = facts_;
    values = { key_label: label, key_id: id, expires: utc(expiresAt), expires_date: expiresAt.toISOString().slice(0, 10) };
    top = facts([['Key', label], ['Access key ID', id], ['Expires', utc(expiresAt)]]);
    topText = `Key: ${label}\nAccess key ID: ${id}\nExpires: ${utc(expiresAt)}`;
    cta = { href: `${site}/keys`, label: fill(copy.button, values) };
  } else {
    const { usedBytes, quota } = facts_;
    const pct = usedPercent(usedBytes, quota), free = formatBytes(Math.max(0, quota - usedBytes));
    values = { used_percent: String(pct), used: formatBytes(usedBytes), quota: formatBytes(quota), free,
      ...(facts_.kind === 'usage_warning' ? { threshold: String(facts_.threshold) } : {}) };
    const caption = `${values.used} of ${values.quota} used · ${free} free`;
    top = meter(pct, caption);
    topText = caption;
    cta = { href: `${site}/billing`, label: fill(copy.button, values) };
    link = { href: `${site}/dashboard`, label: facts_.kind === 'usage_warning' ? 'See what is using the space, or change this warning' : 'See what is using the space' };
  }
  const words = { heading: fill(copy.heading, values), body: fill(copy.body, values), footer: fill(copy.footer, values) };
  const preheader = words.body.split(/\n\s*\n/)[0];
  return {
    to,
    subject: fill(copy.subject, values),
    html: layout({ site, preheader, ...words, top, cta, link }),
    text: plain({ ...words, top: topText, cta, link }),
  };
}

/** Example facts for previews in the admin panel. */
export const SAMPLE_FACTS: Record<EmailKind, EmailFacts> = {
  usage_warning: { kind: 'usage_warning', usedBytes: 412e9, quota: 500e9, threshold: 80 },
  storage_full: { kind: 'storage_full', usedBytes: 498.6e9, quota: 500e9 },
  key_expiry: { kind: 'key_expiry', label: 'my-server', id: 'HBRK7Q2M4XWZ8D3NPLA', expiresAt: new Date('2026-12-25T14:00:00Z') },
  key_created: { kind: 'key_created', label: 'my-server', id: 'HBRK7Q2M4XWZ8D3NPLA', access: 'write', createdAt: new Date('2026-12-25T14:00:00Z') },
  invite: { kind: 'invite', code: 'K7QM-4XWZ-8D3P' },
};
