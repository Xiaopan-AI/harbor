'use client';
import Link from 'next/link';
import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * Pages that never run Google Tag Manager: the access keys page shows a new key's secret, the
 * admin panel can refund customers and create discount codes, and the Overview's bucket
 * explorer shows the names of customers' files and folders.
 * They must be entered and left with full page loads: entering client-side would carry over a
 * running Tag Manager, and leaving client-side would start one in the same page, where it stays
 * when Back returns to the excluded page. Use AppLink for links that can appear on them.
 */
export const NO_ANALYTICS = ['/keys', '/admin', '/dashboard'];
export const withoutAnalytics = (path: string) => NO_ANALYTICS.some((p) => path === p || path.startsWith(`${p}/`));

/** A Link that becomes a plain <a> (a full page load) when leaving or entering a page above. */
export function AppLink({ href, ...rest }: Omit<React.ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const path = usePathname();
  return withoutAnalytics(path) || withoutAnalytics(href) ? <a href={href} {...rest} /> : <Link href={href} {...rest} />;
}

/** Google Tag Manager, when GTM_ID is set and the visitor is signed out (see the root layout), on every page but those above. */
export function Analytics({ id, nonce }: { id?: string; nonce?: string }) {
  const path = usePathname();
  const excluded = withoutAnalytics(path);
  // Redirects to /dashboard (a signed-in visit to / or /invite, a redeemed invite) arrive client-side,
  // where AppLink cannot help: reload, so no Tag Manager from the previous page stays running here.
  useEffect(() => { if (excluded && 'dataLayer' in window) location.reload(); }, [excluded]);
  if (!id || excluded) return null;
  return (
    <>
      <Script id="gtm-init" strategy="afterInteractive" nonce={nonce}>
        {"window.dataLayer = window.dataLayer || []; dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });"}
      </Script>
      <Script id="gtm" strategy="afterInteractive" nonce={nonce} src={`https://www.googletagmanager.com/gtm.js?id=${id}`} />
    </>
  );
}
