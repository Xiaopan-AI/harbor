import 'server-only';
import { env } from './env';

/** Public origin of the site, without a trailing slash, e.g. https://harbr.one. */
export const siteUrl = () => env().APP_URL.replace(/\/+$/, '');
/** Absolute URL for a path on this site. */
export const absolute = (path: string) => `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
/** Whether search engines may index this deployment. Off unless PUBLIC_INDEXING=true. */
export const indexable = () => env().PUBLIC_INDEXING === 'true';

export const SITE_NAME = 'harbr.one';
export const SITE_TAGLINE = 'S3-compatible backup storage, encrypted at rest';
export const SITE_DESCRIPTION =
  'S3-compatible storage for database dumps and server backups. Works with Coolify, Dokploy, restic, rclone and the AWS CLI. Encrypted at rest with keys unique to your account.';
