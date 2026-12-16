import 'server-only';
import { env } from './env';

/** Public origin of the site, without a trailing slash, e.g. https://harbr.one. */
export const siteUrl = () => env().APP_URL.replace(/\/+$/, '');
/** Absolute URL for a path on this site. */
export const absolute = (path: string) => `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
/** Whether search engines may index this deployment. Off unless PUBLIC_INDEXING=true. */
export const indexable = () => env().PUBLIC_INDEXING === 'true';

export const SITE_NAME = 'harbr.one';
export const SITE_TAGLINE = 'Simple, low-cost backup storage';
export const SITE_DESCRIPTION =
  'Simple, low-cost backup storage for your servers. Works with Coolify, Dokploy and other apps with S3 backups built in. 500 GB for €2.99 a month, encrypted at rest.';
