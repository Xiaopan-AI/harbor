import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ARTICLES, articleBySlug } from '@/content/resources';
import { formatDate } from '@/content/resources/format';
import { HARBOR, harborMonthly, SELF_SERVICE_GB } from '@/content/resources/harbor';
import { absolute, SITE_NAME } from '@/lib/site';
import { signInAction } from '../../actions';
import { JsonLd, SiteFooter, SiteHeader } from '../../site';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = articleBySlug((await params).slug);
  if (!article) return {};
  const url = `/resources/${article.slug}`;
  return {
    // Titles already start with "harbr.one", so skip the site-name suffix.
    title: { absolute: article.title },
    description: article.description,
    alternates: { canonical: url },
    openGraph: { type: 'article', title: article.title, description: article.description, url, publishedTime: article.published, modifiedTime: article.updated },
  };
}

export default async function ResourceArticle({ params }: Props) {
  const article = articleBySlug((await params).slug);
  if (!article) notFound();
  const others = ARTICLES.filter((a) => a.slug !== article.slug).sort((a, b) => a.competitor.localeCompare(b.competitor));
  const url = absolute(`/resources/${article.slug}`);
  return (
    <div className="site">
      <SiteHeader />
      <main className="article-wrap">
        <article className="article">
          <nav className="crumbs small" aria-label="Breadcrumb"><Link href="/resources">Resources</Link><span aria-hidden="true">/</span><span>harbr.one vs {article.competitor}</span></nav>
          <header className="stack" style={{ gap: 14 }}>
            <p className="eyebrow">Comparison</p>
            <h1>{article.title}</h1>
            <p className="lede">{article.description}</p>
            <p className="small muted">Updated {formatDate(article.updated)} · {article.competitor} prices and terms checked {formatDate(article.checked)}</p>
          </header>

          <section aria-labelledby="glance">
            <h2 id="glance">At a glance</h2>
            <div className="table-wrap">
              <table className="compare">
                <thead><tr><th scope="col"><span className="visually-hidden">Aspect</span></th><th scope="col">harbr.one</th><th scope="col">{article.competitor}</th></tr></thead>
                <tbody>
                  {article.rows.map((r) => (
                    <tr key={r.label}><th scope="row">{r.label}</th><td>{r.harbor}</td><td>{r.them}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="costs">
            <h2 id="costs">What it costs each month</h2>
            <div className="table-wrap">
              <table className="compare">
                <thead><tr><th scope="col">Stored</th><th scope="col">harbr.one</th><th scope="col">{article.competitor}</th></tr></thead>
                <tbody>
                  {article.costs.map((c) => (
                    <tr key={c.gb}><th scope="row">{c.gb >= 1000 ? `${c.gb / 1000} TB` : `${c.gb} GB`}</th>
                      <td>{harborMonthly(c.gb)}{c.gb > SELF_SERVICE_GB ? '*' : ''}</td><td>{c.them}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="small muted" style={{ marginTop: 10 }}>Storage only, before VAT or sales tax. harbr.one: the 500 GB plan, then 250 GB steps, in euros, with no request or download fees{article.costs.some((c) => c.gb > SELF_SERVICE_GB) ? '; *above 1 TB after a quick review' : ''}. Euro and dollar prices are shown as charged, not converted. {article.costNote}</p>
          </section>

          <div className="prose">{article.body}</div>

          <section className="verdict" aria-label="Which to choose">
            <div className="panel stack" style={{ gap: 10 }}>
              <h2>Choose harbr.one if</h2>
              <ul>{article.chooseHarbor.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
            <div className="panel stack" style={{ gap: 10 }}>
              <h2>Choose {article.competitor} if</h2>
              <ul>{article.chooseThem.map((c) => <li key={c}>{c}</li>)}</ul>
            </div>
          </section>

          <aside className="cta panel strong" aria-label="Try harbr.one">
            <div className="stack" style={{ gap: 6 }}>
              <h2>Try harbr.one</h2>
              <p className="muted">{HARBOR.free}. Point your backup tool at one S3 endpoint; every file is encrypted with keys unique to your account. {HARBOR.access}.</p>
            </div>
            <form action={signInAction}><button className="btn primary" type="submit">Redeem an invite</button></form>
          </aside>

          <section aria-labelledby="sources" className="sources">
            <h2 id="sources">Sources</h2>
            <ol className="small">
              {article.sources.map((s) => <li key={s.url}><a href={s.url} rel="nofollow noopener" target="_blank">{s.label}</a></li>)}
            </ol>
            <p className="small muted">Prices and terms change. Figures for {article.competitor} come from its public pages on {formatDate(article.checked)}; check them before you decide. {article.competitor} is a trademark of its owner, used here only to identify the service compared. {SITE_NAME} is not affiliated with it.</p>
          </section>
        </article>

        {others.length > 0 && (
          <nav className="more" aria-labelledby="more">
            <h2 id="more">More comparisons</h2>
            <ul className="more-list">{others.map((a) => <li key={a.slug}><Link href={`/resources/${a.slug}`}>harbr.one vs {a.competitor}</Link></li>)}</ul>
          </nav>
        )}
      </main>
      <SiteFooter />
      <JsonLd data={{
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'Article', headline: article.title, description: article.description, datePublished: article.published, dateModified: article.updated,
            mainEntityOfPage: url, url, image: absolute('/opengraph-image'), author: { '@type': 'Organization', name: SITE_NAME, url: absolute('/') },
            publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: absolute('/brand/harbr-icon-512.png') } } },
          { '@type': 'BreadcrumbList', itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Resources', item: absolute('/resources') },
            { '@type': 'ListItem', position: 2, name: `harbr.one vs ${article.competitor}`, item: url },
          ] },
        ],
      }} />
    </div>
  );
}
