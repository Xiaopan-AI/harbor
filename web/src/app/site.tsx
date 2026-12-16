import Link from 'next/link';
import { signInAction } from './actions';
import { Brand } from './brand';

/** Header for public pages: brand, Resources, sign in. */
export function SiteHeader() {
  return (
    <header className="site-header">
      <Brand />
      <nav className="site-nav" aria-label="Site">
        <Link href="/resources">Resources</Link>
        <form action={signInAction}><button className="btn" type="submit">Sign in</button></form>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="stack" style={{ gap: 8 }}>
        <Brand />
        <p className="small muted">S3-compatible backup storage, encrypted at rest. Open source under the MIT License.</p>
      </div>
      <nav className="footer-links" aria-label="Footer">
        <Link href="/resources">Resources</Link>
        <a href="https://github.com/Xiaopan-AI/harbor">Source code</a>
        <a href="https://github.com/Xiaopan-AI/harbor/blob/main/SECURITY.md">Security</a>
        <a href="mailto:hello@xiaopan.ai">Contact</a>
      </nav>
    </footer>
  );
}

/** Structured data for search engines. `<` is escaped so the JSON cannot close the script tag. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
