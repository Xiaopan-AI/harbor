import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const cloudflareR2: Article = {
  slug: 'harbr-one-vs-cloudflare-r2',
  competitor: 'Cloudflare R2',
  title: 'harbr.one vs Cloudflare R2 for backups',
  description: 'Cloudflare R2 has free downloads, but bills per request, raises its price in 2027 and comes with a Cloudflare account to manage. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$0.0185 per GB a month for new subscribers from 1 January 2027 ($0.015 before)' },
    { label: 'Free to start', harbor: HARBOR.free, them: '10 GB a month and a monthly allowance of requests' },
    { label: 'Restoring your backups', harbor: 'Free', them: 'Free' },
    { label: 'Per-request fees', harbor: 'None', them: 'Yes, beyond the free allowance' },
    { label: 'A key for each server', harbor: 'One click', them: 'Per bucket, read-only or read/write, optional expiry' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Cloudflare\'s own lock rules, not the S3 kind' },
    { label: 'Getting started', harbor: 'Invite and Google sign-in', them: 'A Cloudflare account and an R2 subscription' },
  ],
  costs: [{ gb: 100, them: '$1.67' }, { gb: 500, them: '$9.07' }, { gb: 1000, them: '$18.32' }, { gb: 2000, them: '$36.82' }],
  costNote: 'Cloudflare: $0.0185 per GB, the price for new subscribers from 1 January 2027, after the free 10 GB and before request charges; downloads are free.',
  chooseHarbor: [
    'You only want backup storage, not a Cloudflare account to manage.',
    'You want a bill with no per-request charges and a price that is not about to change.',
    'You keep a few hundred gigabytes: 500 GB is €2.99 a month plus VAT, against about $9.07 at R2\'s 2027 price.',
  ],
  chooseThem: [
    'You store well under 150 GB: R2\'s per-GB price, with free downloads, is then lower than €2.99.',
    'You already use Cloudflare, or serve files publicly where free downloads matter.',
    'You need lock rules, or your data kept in the EU or the US specifically.',
  ],
  body: (
    <>
      <p>Cloudflare R2 made downloads free, which is great for serving files to the public. Backups are the opposite: you upload every night and download rarely. There, free downloads matter less than the rest of the bill.</p>

      <h2>A price rise in January 2027</h2>
      <p>R2 storage costs $0.015 per GB a month today. New subscribers from 1 January 2027 pay $0.0185, and existing pay-as-you-go customers move to it after 15 March 2027. 1 TB of backups then costs about $18.32 a month.</p>

      <h2>Requests are billed</h2>
      <p>Beyond a monthly free allowance, R2 charges for every upload and read. A normal nightly backup stays inside the allowance, but a job stuck in a loop is billed per request. harbr.one has no per-request fees, and when your space is full it stops uploads instead of growing the bill.</p>

      <h2>Where R2 is better</h2>
      <p>R2 is a strong choice if you already use Cloudflare, serve files publicly, or need your data kept in the EU or the US. Its keys can be limited to one bucket, and it has its own lock rules. harbr.one keeps one copy and is a much younger service.</p>

      <h2>The short version</h2>
      <p>Building on Cloudflare? R2. Want backup storage with no per-request billing and nothing else attached? harbr.one.</p>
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
