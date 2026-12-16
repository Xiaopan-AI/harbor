import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signInAction } from './actions';
import { JsonLd, SiteFooter, SiteHeader } from './site';
import { currentUser } from '@/lib/session';
import { env } from '@/lib/env';
import { absolute, SITE_DESCRIPTION, SITE_NAME } from '@/lib/site';

const TITLE = 'S3-compatible backup storage for Coolify, Dokploy and restic';

export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME} · ${TITLE}` },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { title: `${SITE_NAME} · ${TITLE}`, description: SITE_DESCRIPTION, url: '/' },
};

const FAQ = [
  { q: 'Which backup tools work with harbr.one?', a: 'Anything that writes to S3-compatible storage: Coolify and Dokploy database backups, restic, rclone, Kopia, pg_dump scripts with the AWS CLI, and most backup plugins. Use path-style addressing and the region us-east-1.' },
  { q: 'Is my data encrypted?', a: 'Yes. File contents and names are encrypted with keys unique to your account before they reach the storage provider. This is encryption at rest, not end-to-end: for zero-knowledge backups, also encrypt before uploading, as restic and Kopia do by default.' },
  { q: 'How does pricing work?', a: 'Every account starts with 256 MB free, no card needed. Paid storage starts at 500 GB for €2.99 a month, and each further 250 GB adds €1.49 a month, with more than 1 TB after a quick review. Prices exclude VAT. You pay for storage only, with no per-request or download fees.' },
  { q: 'Can I give each server its own key?', a: 'Yes. Create a key per server, make it read only or set an expiry, and revoke it in one click. Revoking takes effect on the very next request.' },
  { q: 'What is not supported?', a: 'harbr.one covers what backups need, not all of Amazon S3: there is no versioning, Object Lock, lifecycle rules, bucket policies or public buckets. Files are shared only through signed links that expire within 7 days.' },
];

export default async function Landing() {
  if (await currentUser()) redirect('/dashboard');
  return (
    <div className="site">
      <SiteHeader />
      <main className="landing">
        <section className="hero">
          <div className="stack" style={{ gap: 24 }}>
            <h1>A quiet place for your backups.</h1>
            <p className="muted" style={{ fontSize: 18 }}>
              S3-compatible storage for database dumps and server backups. Point Coolify, Dokploy, restic or rclone at one endpoint and forget about it.
            </p>
            <form action={signInAction} className="row">
              <button className="btn primary" type="submit">Redeem an invite</button>
              <span className="muted small">256 MB free. Invite only for now.</span>
            </form>
          </div>
          <div className="terminal mono" role="img" aria-label="Example S3 client settings">{`# any S3 client
endpoint   ${env().S3_ENDPOINT}
region     us-east-1
bucket     my-bucket
secret     shown once, then gone`}</div>
        </section>
        <section className="features" aria-label="What you get">
          <div className="stack" style={{ gap: 8 }}><h2>Encrypted at rest</h2><p className="muted">File contents and names are encrypted with keys unique to your account before they reach the storage provider.</p></div>
          <div className="stack" style={{ gap: 8 }}><h2>Keys you control</h2><p className="muted">Create a key per server, make it read only or give it an expiry, and revoke it in one click.</p></div>
          <div className="stack" style={{ gap: 8 }}><h2>Private by default</h2><p className="muted">Nothing is public. Share a file with a signed link that expires within 7 days.</p></div>
        </section>
        <section className="faq" aria-labelledby="faq">
          <h2 id="faq">Questions</h2>
          <dl>
            {FAQ.map((f) => <div key={f.q}><dt>{f.q}</dt><dd className="muted">{f.a}</dd></div>)}
          </dl>
          <p className="muted">Comparing options? See how harbr.one stacks up against <Link href="/resources">Amazon S3, Backblaze B2, Wasabi, Cloudflare R2 and others</Link>.</p>
        </section>
      </main>
      <SiteFooter />
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'Organization', name: SITE_NAME, url: absolute('/'), logo: absolute('/brand/harbr-icon-512.png') },
          { '@type': 'WebSite', name: SITE_NAME, url: absolute('/'), description: SITE_DESCRIPTION },
          { '@type': 'FAQPage', mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
        ],
      }} />
    </div>
  );
}
