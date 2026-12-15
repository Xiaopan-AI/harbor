import type { Metadata } from 'next';
import Link from 'next/link';
import { ARTICLES } from '@/content/resources';
import { formatDate } from '@/content/resources/format';
import { absolute } from '@/lib/site';
import { JsonLd, SiteFooter, SiteHeader } from '../site';

const TITLE = 'Backup storage comparisons';
const DESCRIPTION = 'How harbr.one compares with Amazon S3, Backblaze B2, Wasabi, Cloudflare R2 and other S3-compatible storage for database and server backups.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/resources' },
  openGraph: { title: TITLE, description: DESCRIPTION, url: '/resources' },
};

export default function Resources() {
  const articles = [...ARTICLES].sort((a, b) => a.competitor.localeCompare(b.competitor));
  return (
    <div className="site">
      <SiteHeader />
      <main className="resources">
        <div className="stack" style={{ gap: 12 }}>
          <p className="eyebrow">Resources</p>
          <h1>{TITLE}</h1>
          <p className="lede">Choosing where your backups live? These pages compare harbr.one with the storage services developers most often use for database dumps and server backups: prices, limits, encryption and the catches, with sources.</p>
        </div>
        <ul className="cards" aria-label="Comparisons">
          {articles.map((a) => (
            <li key={a.slug}>
              <Link className="card" href={`/resources/${a.slug}`}>
                <span className="card-title">{a.title}</span>
                <span className="muted small">{a.description}</span>
                <span className="muted small">Updated {formatDate(a.updated)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <SiteFooter />
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'CollectionPage', name: TITLE, description: DESCRIPTION, url: absolute('/resources'),
        hasPart: articles.map((a) => ({ '@type': 'Article', headline: a.title, url: absolute(`/resources/${a.slug}`) })),
      }} />
    </div>
  );
}
