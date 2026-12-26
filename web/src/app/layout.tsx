import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import { cookies, headers } from 'next/headers';
import { sessionCookie } from '@/lib/csp';
import { env } from '@/lib/env';
import { indexable, SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, siteUrl } from '@/lib/site';
import { Analytics } from './analytics';
import './globals.css';

const sans = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' });

export async function generateMetadata(): Promise<Metadata> {
  const index = indexable();
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: `${SITE_NAME} · ${SITE_TAGLINE}`, template: `%s · ${SITE_NAME}` },
    description: SITE_DESCRIPTION,
    applicationName: SITE_NAME,
    // Staging and other non-production copies must never appear in search results.
    robots: index ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en_US' },
    twitter: { card: 'summary_large_image' },
  };
}
// Every page depends on the session or on runtime settings, so nothing is rendered at build time.
export const dynamic = 'force-dynamic';
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#F5F5F1' };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Tag Manager runs only for signed-out visitors: on the same site as a session it could create
  // an access key in the visitor's name and read the secret, whichever page it was loaded on.
  const [jar, sent] = await Promise.all([cookies(), headers()]);
  const gtm = jar.has(sessionCookie()) ? undefined : env().GTM_ID;
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>
        {children}
        <Analytics id={gtm} nonce={sent.get('x-nonce') ?? undefined} />
      </body>
    </html>
  );
}
