'use client';
import Script from 'next/script';
import { usePathname } from 'next/navigation';

/**
 * Pages that never run Google Tag Manager: the access keys page shows a new key's secret.
 * Links to them must be plain <a> elements, so the browser loads them fresh instead of
 * carrying over a page where Tag Manager is already running.
 */
export const NO_ANALYTICS = ['/keys'];
export const withoutAnalytics = (path: string) => NO_ANALYTICS.some((p) => path === p || path.startsWith(`${p}/`));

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
