import { emailCopy } from '@/lib/notify';
import { isSuperAdmin } from '@/lib/session';
import { siteUrl } from '@/lib/site';
import { escapeHtml, isEmailKind, renderEmail, SAMPLE_FACTS } from '@/lib/storage-emails';

// The saved wording of one automatic email, rendered with example figures, for the admin panel.
export async function GET(_: Request, { params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!(await isSuperAdmin()) || !isEmailKind(kind)) return new Response('Not found', { status: 404 });
  const email = renderEmail('you@example.com', SAMPLE_FACTS[kind], await emailCopy(kind), siteUrl());
  // The subject sits above the email, as a mail client shows it.
  const html = email.html.replace('<body style="margin:0;padding:0;', `<body style="margin:0;padding:0;"><div style="font:14px system-ui,sans-serif;padding:12px 16px;border-bottom:1px solid #DDDED8;background:#fff"><b>Subject:</b> ${escapeHtml(email.subject)}</div><div style="`);
  return new Response(html.replace('</body>', '</div></body>'), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
}
