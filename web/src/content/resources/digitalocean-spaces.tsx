import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const digitaloceanSpaces: Article = {
  slug: 'harbr-one-vs-digitalocean-spaces',
  competitor: 'DigitalOcean Spaces',
  title: 'harbr.one vs DigitalOcean Spaces for database backups',
  description: 'DigitalOcean Spaces is simple and fairly priced at $5 a month for 250 GiB. How it compares with harbr.one on free use, keys, encryption and backup safety.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$5 a month including 250 GiB and 1,024 GiB of downloads; then $0.02 per GiB' },
    { label: 'Free to start', harbor: HARBOR.free, them: '$5 credit for 90 days; payment method required at signup' },
    { label: 'Minimum charge', harbor: 'None', them: '$5 a month while any bucket exists' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: '1,024 GiB included, then $0.01 per GiB' },
    { label: 'Per-server keys', harbor: 'Read-only or read/write, optional expiry, revoke in one click', them: 'Per-bucket keys: read, or read/write/delete; no expiry documented' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Encrypted at rest; customer-provided keys (SSE-C) per request' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'Versioning through the API only; Object Lock not documented' },
    { label: 'Regions', harbor: 'One endpoint', them: '13 regions' },
  ],
  costs: [{ gb: 100, them: '$5.00' }, { gb: 500, them: '$9.31' }, { gb: 1000, them: '$18.63' }, { gb: 2000, them: '$37.25' }],
  costNote: 'DigitalOcean: $5 including 250 GiB, then $0.02 per GiB; 1,024 GiB of downloads a month included.',
  chooseHarbor: [
    'You want to start free, without a card, and only pay when you outgrow 256 MB.',
    'You store more than 250 GiB: 500 GB is €2.99 and 1 TB €5.97 a month plus VAT, against $9.31 and $18.63.',
    'You want keys that expire on their own, for temporary servers and contractors.',
    'You want every file and file name encrypted with keys unique to your account by default.',
  ],
  chooseThem: [
    'Your servers run on DigitalOcean: Droplet-to-Spaces traffic in the same region is free and fast.',
    'You want to pick a region close to your servers, from 13.',
    'You also serve public files and want a built-in CDN.',
  ],
  body: (
    <>
      <p>DigitalOcean Spaces is one of the friendlier S3 services: one price, generous included transfer, no request fees, and a control panel a developer can understand. It is a fair benchmark, and it is cheaper than the hyperscalers for backups. Here is where harbr.one differs.</p>

      <h2>Pricing: a flat fee either way</h2>
      <p>Spaces costs $5 a month, which includes 250 GiB of storage and 1,024 GiB of outbound transfer; extra storage is $0.02 per GiB and extra transfer $0.01 per GiB. Billing starts with your first bucket and runs while any bucket exists, and DigitalOcean does not offer refunds. A 1 TB backup set comes to about $18.63 a month, with a full restore covered by the included transfer.</p>
      <p>harbr.one starts free with 256 MB and no card, which covers small databases and lets you test a backup and restore before paying anything. Paid storage starts at 500 GB for €2.99 a month plus VAT and grows 250 GB at a time, and downloads are never charged.</p>

      <h2>Keys: close, with one difference</h2>
      <p>Spaces has per-bucket keys with read or read/write/delete permissions, which is good practice and better than many providers. It does not document key expiry. harbr.one keys can be read only and can expire on a date you choose, which suits temporary servers, CI jobs and contractors; revoking takes effect on the next request. In the other direction, a harbr.one key reaches all buckets in the account, whereas a Spaces key can be limited to one bucket.</p>

      <h2>Encryption</h2>
      <p>DigitalOcean states that Spaces data is encrypted at rest, and supports customer-provided keys per request. harbr.one encrypts every file's contents and name with keys unique to your account before it reaches the storage provider underneath, with nothing to configure. Neither is end-to-end; for that, encrypt before upload.</p>

      <h2>Backup safety features</h2>
      <p>Spaces supports versioning, though only through the API, not the control panel. Object Lock is not in its S3 compatibility documentation. harbr.one has neither versioning nor Object Lock and keeps a single copy at its storage provider. If protection against deletion by a stolen key matters to you, neither service is the full answer; keep a second copy elsewhere.</p>

      <h2>The short version</h2>
      <p>Running on DigitalOcean already? Spaces is a sensible choice, especially for traffic between Droplets and Spaces in one region. Running servers anywhere else and want to start free, use expiring per-server keys and have encryption on by default? Try harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'Spaces pricing (docs)', url: 'https://docs.digitalocean.com/products/spaces/details/pricing/' },
    { label: 'Spaces pricing and FAQ', url: 'https://www.digitalocean.com/pricing/spaces-object-storage' },
    { label: 'Spaces limits', url: 'https://docs.digitalocean.com/products/spaces/details/limits/' },
    { label: 'Spaces S3 compatibility', url: 'https://docs.digitalocean.com/products/spaces/reference/s3-compatibility/' },
    { label: 'Managing Spaces access keys', url: 'https://docs.digitalocean.com/products/spaces/how-to/manage-access/' },
    { label: 'Spaces shared responsibility model', url: 'https://www.digitalocean.com/security/shared-responsibility-model-spaces' },
    { label: 'Spaces regional availability', url: 'https://docs.digitalocean.com/products/spaces/details/availability/' },
    { label: 'DigitalOcean payment methods', url: 'https://docs.digitalocean.com/support/payment-methods/' },
  ],
};
