import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signInAction } from './actions';
import { WaitlistForm } from './forms';
import { JsonLd, SiteFooter, SiteHeader } from './site';
import { currentUser } from '@/lib/session';
import { env } from '@/lib/env';
import { waitlistConfig } from '@/lib/notify';
import { absolute, SITE_DESCRIPTION, SITE_NAME } from '@/lib/site';
import { refId } from '@/lib/waitlist';

const TITLE = 'Simple S3 backup storage for Coolify and Dokploy';

export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME} · ${TITLE}` },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { title: `${SITE_NAME} · ${TITLE}`, description: SITE_DESCRIPTION, url: '/' },
};

const FAQ = [
  { q: 'Which apps can back up to harbr.one?', a: 'Coolify and Dokploy, and most other apps with S3 backups built in, such as Cloudron, Dokku, TrueNAS, Synology Hyper Backup and UpdraftPlus for WordPress. So does restic, for a cheap off-site copy. Paste in the address, the region us-east-1 and a key, and you are done.' },
  { q: 'How much space do I need?', a: 'Less than you think: compressed database backups are small, and most people never outgrow the 500 GB plan. Start with 1 GB free and upgrade when you need to.' },
  { q: 'How does pricing work?', a: 'Every account starts with 1 GB free, no card needed. 500 GB is €2.99 a month, and each extra 250 GB adds €1.49, with more than 1 TB after a quick review. Prices exclude VAT. Restores and requests are free, and when your space is full, uploads stop: your bill never grows on its own.' },
  { q: 'Is my data safe?', a: 'Your files and their names are encrypted with keys unique to your account before they are stored, so they are unreadable at our storage provider. For backups that only you can ever read, use an app that also encrypts before uploading, such as restic.' },
  { q: 'What is harbr.one not for?', a: 'It is made for backups only: it does not host websites or public files. It keeps one copy and cannot lock backups against deletion, so keep a second copy of anything irreplaceable.' },
];

// Directory listings that link back to us. Add one line per badge; height is unified in CSS.
const BADGES = [
  { href: 'https://another.directory/tools/harbr-one', src: 'https://another.directory/badges/listed-light.svg', alt: 'Listed on Another Directory', width: 214, height: 48 },
  { href: 'https://www.producthunt.com/products/harbr-one?embed=true&utm_source=badge-featured&utm_medium=badge&utm_campaign=badge-harbr-one', src: 'https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1381551&theme=neutral&t=1798161830142', alt: 'harbr.one - A quiet place for your backups. | Product Hunt', width: 250, height: 54 },
  { href: 'https://launchfree.io/listings/harbr-one.html', src: 'https://launchfree.io/badge-light.svg', alt: 'Listed on The Runway - LaunchFree.io', width: 250, height: 56 },
];

export default async function Landing({ searchParams }: { searchParams: Promise<{ ref?: string | string[] }> }) {
  if (await currentUser()) redirect('/dashboard');
  const waitlist = waitlistConfig() !== null;
  return (
    <div className="site">
      <SiteHeader />
      <main className="landing">
        <section className="hero">
          <div className="stack" style={{ gap: 24 }}>
            <h1>A quiet place for your backups.</h1>
            <p className="muted" style={{ fontSize: 18 }}>
              Simple, low-cost backup storage. Point Coolify, Dokploy or your other apps at it once, and stop worrying about backups.
            </p>
            <form action={signInAction} className="row">
              <button className="btn primary" type="submit">Redeem an invite</button>
              <span className="muted small">1 GB free. Invite only for now.</span>
            </form>
          </div>
          <div className="terminal mono" role="img" aria-label="Example S3 client settings">{`# your backup settings
endpoint   ${env().S3_ENDPOINT}
region     us-east-1
bucket     my-bucket
secret     shown once, then gone`}</div>
        </section>
        {waitlist && (
          <section id="waitlist" className="waitlist" aria-labelledby="waitlist-heading">
            <div className="stack" style={{ gap: 6 }}>
              <h2 id="waitlist-heading">No invite yet? Get on the waitlist.</h2>
              <p>Leave your email and we'll send you an invite code as soon as a spot opens.</p>
            </div>
            <WaitlistForm refId={refId((await searchParams).ref)} />
          </section>
        )}
        <section className="features" aria-label="What you get">
          <div className="stack" style={{ gap: 8 }}><h2>Set up and forget</h2><p className="muted">Paste an address and a key into your backup settings. That is all.</p></div>
          <div className="stack" style={{ gap: 8 }}><h2>Encrypted at rest</h2><p className="muted">Your files and their names are encrypted with keys only your account uses.</p></div>
          <div className="stack" style={{ gap: 8 }}><h2>Low-cost peace of mind</h2><p className="muted">500 GB for €2.99 a month plus VAT. Restores are always free.</p></div>
        </section>
        <section className="faq" aria-labelledby="faq">
          <h2 id="faq">Questions</h2>
          <div className="stack lg">
            <dl>
              {FAQ.map((f) => <div key={f.q}><dt>{f.q}</dt><dd className="muted">{f.a}</dd></div>)}
            </dl>
            <p className="muted">Comparing options? See how harbr.one compares with <Link href="/resources">Amazon S3, Backblaze B2, Wasabi, Cloudflare R2 and others</Link>.</p>
          </div>
        </section>
        <section className="badges" aria-label="Listed on">
          {BADGES.map((b) => (
            <a key={b.href} href={b.href} title={b.alt}><img src={b.src} alt={b.alt} width={b.width} height={b.height} loading="lazy" /></a>
          ))}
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
