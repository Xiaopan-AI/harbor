import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const cloudflareR2: Article = {
  slug: 'harbr-one-vs-cloudflare-r2',
  competitor: 'Cloudflare R2',
  title: 'harbr.one vs Cloudflare R2 for backups',
  description: 'Cloudflare R2 has free egress but per-request pricing, no S3 versioning, and a price rise to $0.0185/GB from January 2027. How harbr.one compares for backups.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$0.0185 per GB-month for new subscribers from Jan 1, 2027 ($0.015 before)' },
    { label: 'Free to start', harbor: HARBOR.free, them: '10 GB-month, 1M writes and 10M reads a month' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: 'Free' },
    { label: 'Requests', harbor: 'Not charged', them: '$4.50 per million writes, $0.36 per million reads beyond the free tier' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Always on (AES-256)' },
    { label: 'Per-server keys', harbor: 'Read-only or read/write, optional expiry, revoke in one click', them: 'API tokens, read-only or read/write, per bucket, optional expiry' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'No S3 versioning or Object Lock; R2\'s own bucket lock rules instead' },
    { label: 'Signup', harbor: 'Invite and Google sign-in', them: 'Cloudflare account and an R2 subscription checkout' },
  ],
  costs: [{ gb: 100, them: '$1.67' }, { gb: 500, them: '$9.07' }, { gb: 1000, them: '$18.32' }, { gb: 2000, them: '$36.82' }],
  costNote: 'Cloudflare: $0.0185 per GB, the price for new subscribers from 1 January 2027, after the free 10 GB and before request charges; downloads are free.',
  chooseHarbor: [
    'You only want backup storage, not a Cloudflare account with an R2 subscription to manage.',
    'You prefer a bill with no per-request line items.',
    'You want a price that is not about to change.',
    'You store hundreds of gigabytes: 500 GB is €2.99 a month plus VAT, against about $9.07 at R2\'s 2027 price.',
  ],
  chooseThem: [
    'You store well under 150 GB: R2\'s per-GB price, with free downloads, then costs less than harbr.one\'s €2.99 starting plan.',
    'You already use Cloudflare and want storage next to Workers and the CDN.',
    'You serve files publicly and free egress at global scale matters.',
    'You need retention locks (R2 bucket lock rules) or a choice of EU or US jurisdiction.',
  ],
  body: (
    <>
      <p>Cloudflare R2 changed the market by making downloads free. For serving files to the public that is a big deal, and R2 is a fine product. For backups, where you upload every night and download rarely, free egress matters less than the rest of the bill, and R2's storage price is going up.</p>

      <h2>A price rise in January 2027</h2>
      <p>R2 Standard storage costs $0.015 per GB-month today. Cloudflare's pricing page says that anyone who subscribes or re-subscribes on or after January 1, 2027 pays $0.0185 from the start, and existing pay-as-you-go subscribers move to the new price after March 15, 2027. At the new rate, 1 TB of backups is about $18.32 a month in storage alone.</p>

      <h2>Requests are billed</h2>
      <p>R2 charges per operation beyond a monthly free tier: $4.50 per million writes and $0.36 per million reads. A typical nightly backup stays within the free tier, so for most small users this is a non-issue. But a misconfigured job that lists or re-uploads in a loop is billed per request. harbr.one does not charge per request, and when you reach your storage it refuses uploads instead of billing more.</p>

      <h2>Not all of S3</h2>
      <p>R2 does not implement S3 versioning or the S3 Object Lock API. It has its own bucket lock rules, configured through the dashboard, Wrangler or Cloudflare's REST API. Backup tools that expect S3 Object Lock cannot use them. harbr.one does not offer versioning or Object Lock either; if you need immutability through the S3 API, neither is the right pick.</p>

      <h2>Keys and encryption: a draw</h2>
      <p>R2 encrypts everything at rest by default and offers per-bucket API tokens with read-only and read/write permissions. harbr.one also encrypts by default, with keys unique to your account, and its keys can be read only, expiring, and revoked instantly, but they cover the whole account rather than one bucket. On this point R2 is at least as good.</p>

      <h2>Where R2 is better</h2>
      <p>Free egress at any scale, Cloudflare's global network, integration with Workers, and guaranteed EU or US data jurisdictions. harbr.one keeps a single copy at its storage provider and is a much younger service.</p>

      <h2>The short version</h2>
      <p>Building on Cloudflare, or serving public files? R2. Want a backup target with no per-request billing, no subscription checkout, and nothing else attached? harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'Cloudflare R2 pricing', url: 'https://developers.cloudflare.com/r2/pricing/' },
    { label: 'R2 S3 API compatibility', url: 'https://developers.cloudflare.com/r2/api/s3/api/' },
    { label: 'R2 bucket locks', url: 'https://developers.cloudflare.com/r2/buckets/bucket-locks/' },
    { label: 'R2 data security (encryption)', url: 'https://developers.cloudflare.com/r2/reference/data-security/' },
    { label: 'R2 API tokens', url: 'https://developers.cloudflare.com/r2/api/tokens/' },
    { label: 'R2 data location and jurisdictions', url: 'https://developers.cloudflare.com/r2/reference/data-location/' },
    { label: 'Getting started with R2', url: 'https://developers.cloudflare.com/r2/get-started/' },
  ],
};
