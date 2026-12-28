// Content Security Policy, set per request by src/proxy.ts with a fresh script nonce.
import { BADGE_IMAGES } from './badges';
import { env } from './env';

/** Logto's session cookie. Its presence alone means "signed in" here: a stale one only turns analytics off. */
export const sessionCookie = () => `logto_${env().LOGTO_APP_ID}`;

// Where Google Tag Manager and the Google Analytics it loads send their beacons.
const ANALYTICS = 'https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com';

/**
 * Scripts only with this request's nonce (and what they load, for Next's chunks and Tag Manager).
 * Signed in, nothing may leave the page for another site: Tag Manager is never loaded then, and
 * an injected script could not send a key secret or file names anywhere. Signed out, analytics
 * may send beacons and pages may show any https image. Badge images are allowed either way: the home
 * page is shown to a visitor whose session cookie outlived the session.
 */
export function contentSecurityPolicy(nonce: string, signedIn: boolean, dev = process.env.NODE_ENV === 'development') {
  // Form posts without JavaScript are redirected to Logto (sign in and out) and Stripe (checkout, billing portal).
  const forms = `'self' ${new URL(env().LOGTO_ENDPOINT).origin} https://checkout.stripe.com https://billing.stripe.com`;
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? ` 'unsafe-eval'` : ''}`,
    `style-src 'self' 'unsafe-inline'`, // React style attributes; styles cannot run code
    `img-src 'self' data: blob:${signedIn ? ` ${BADGE_IMAGES}` : ` https:`}`,
    `font-src 'self'`,
    `connect-src 'self'${signedIn ? '' : ` ${ANALYTICS}`}${dev ? ' ws:' : ''}`,
    `frame-src ${signedIn ? `'none'` : 'https://*.googletagmanager.com'}`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action ${forms}`,
    `frame-ancestors 'none'`,
  ].join('; ');
}
