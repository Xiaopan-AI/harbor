'use client';
import Link from 'next/link';
import Script from 'next/script';
import { usePathname } from 'next/navigation';

/**
 * Pages that never run Google Tag Manager: the access keys page shows a new key's secret, and
 * the admin panel can refund customers and create discount codes.
 * They must be entered and left with full page loads: entering client-side would carry over a
 * running Tag Manager, and leaving client-side would start one in the same page, where it stays
 * when Back returns to the excluded page. Use AppLink for links that can appear on them.
 */
export const NO_ANALYTICS = ['/keys', '/admin'];
export const withoutAnalytics = (path: string) => NO_ANALYTICS.some((p) => path === p || path.startsWith(`${p}/`));

/** A Link that becomes a plain <a> (a full page load) when leaving or entering a page above. */
export function AppLink({ href, ...rest }: Omit<React.ComponentProps<typeof Link>, 'href'> & { href: string }) {
  const path = usePathname();
  return withoutAnalytics(path) || withoutAnalytics(href) ? <a href={href} {...rest} /> : <Link href={href} {...rest} />;
}

/** Google Tag Manager, when GTM_ID is set, on every page but those above. */
export function Analytics({ id }: { id?: string }) {
  const path = usePathname();
  if (!id || withoutAnalytics(path)) return null;
  return (
    <>
      <Script id="gtm-init" strategy="afterInteractive">
        {"window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date());"}
      </Script>
      <Script id="gtm" strategy="afterInteractive" src={`https://www.googletagmanager.com/gtm.js?id=${id}`} />
    </>
  );
}
