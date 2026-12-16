import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const backblazeB2: Article = {
  slug: 'harbr-one-vs-backblaze-b2',
  competitor: 'Backblaze B2',
  title: 'harbr.one vs Backblaze B2 for database backups',
  description: 'Backblaze B2 is cheap per terabyte, but encryption is opt-in and every bucket keeps old versions, so deleted backups can keep costing. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$6.95 per TB-month; no request fees' },
    { label: 'Free to start', harbor: HARBOR.free, them: 'First 10 GB always free' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: 'Free up to 3× your stored data per month, then $0.01 per GB' },
    { label: 'Encryption at rest', harbor: 'Always on, contents and names, keys unique to your account', them: 'Opt-in per bucket; file names and metadata are not encrypted' },
    { label: 'Deleting a backup', harbor: 'Frees the space immediately', them: 'Buckets are always versioned; old versions stay until a lifecycle rule removes them' },
    { label: 'Per-server keys', harbor: 'Read-only or read/write, optional expiry, revoke in one click', them: 'Per-bucket or per-prefix keys, read-only, optional expiry' },
    { label: 'Object Lock', harbor: 'Not available', them: 'Governance and compliance modes, legal hold' },
    { label: 'Regions', harbor: 'One endpoint', them: '4 regions; fixed per account at signup' },
  ],
  costs: [{ gb: 100, them: '$0.63' }, { gb: 500, them: '$3.41' }, { gb: 1000, them: '$6.88' }, { gb: 2000, them: '$13.83' }],
  costNote: 'Backblaze: $6.95 per TB after the first 10 GB; downloads up to three times your stored data are free.',
  chooseHarbor: [
    'You want encryption, including file names, on by default without remembering to switch it on per bucket.',
    'You want a deleted backup to stop counting at once, without setting up lifecycle rules in a separate console.',
    'You want to give each server its own key from a simple dashboard.',
  ],
  chooseThem: [
    'Price per terabyte decides it: $6.95 per TB with free requests is very hard to beat.',
    'You store a few hundred gigabytes or less: at B2\'s per-GB price that costs less than harbr.one\'s €2.99 starting plan.',
    'You need Object Lock to make backups undeletable for a period.',
    'You want keys limited to one bucket or one folder prefix.',
    'You need a choice of US, Canadian or EU regions.',
  ],
  body: (
    <>
      <p>Backblaze B2 is one of the most popular homes for server backups, and for good reasons: $6.95 per TB a month, no request fees, generous free downloads, and solid documentation. Coolify and Dokploy both list it. If cost per terabyte is your main concern, B2 is a strong choice. These are the places where its defaults differ from harbr.one's.</p>

      <h2>Encryption is a setting you have to turn on</h2>
      <p>B2's server-side encryption is opt-in per bucket, and Backblaze notes that files uploaded before it was enabled are not encrypted. File names, bucket names and other metadata are not encrypted at all. A file called <code>prod-customers-2026-12-16.sql.gz</code> is readable as a name even when its contents are encrypted.</p>
      <p>On harbr.one there is no setting: every file's contents and name are encrypted with keys unique to your account before they reach the storage provider. This is encryption at rest, not end-to-end; for that, encrypt before upload with a tool such as restic.</p>

      <h2>Deleted backups can linger on the bill</h2>
      <p>B2 buckets are always versioned. When a backup tool deletes or overwrites an old dump through the S3 API, B2 hides the file but keeps the earlier version, which still counts as storage until a lifecycle rule removes it. Lifecycle rules can be set only in the Backblaze web console or the native B2 API, not through the S3 API that Coolify, Dokploy and restic use. Forget the rule and your rotation of nightly dumps quietly accumulates every dump you ever "deleted".</p>
      <p>On harbr.one, deleting a backup deletes it, and its space is free again straight away.</p>

      <h2>Keys</h2>
      <p>B2's application keys are good: they can be limited to one bucket or a file-name prefix, made read-only and given an expiry. Here B2 is ahead: a harbr.one key reaches every bucket in the account, so separate projects that must not see each other belong in separate accounts. harbr.one's advantage is only simplicity, a label, a permission and an optional expiry in one dialog.</p>

      <h2>Where B2 is better</h2>
      <p>Price, regions and Object Lock. B2 is cheaper per terabyte than most of the market, offers US West, US East, Canada and EU regions, and supports Object Lock in governance and compliance modes, which protects backups from deletion even by someone holding your keys. harbr.one has no Object Lock and keeps a single copy at its storage provider.</p>

      <h2>The short version</h2>
      <p>If you are comfortable enabling encryption per bucket and setting lifecycle rules, B2 is excellent value. If you want encryption of contents and names by default, deletes that really delete, and nothing to configure beyond a key, harbr.one is the simpler backup target.</p>
    </>
  ),
  sources: [
    { label: 'Backblaze B2 pricing', url: 'https://www.backblaze.com/cloud-storage/pricing' },
    { label: 'Backblaze B2 transaction pricing', url: 'https://www.backblaze.com/cloud-storage/transaction-pricing' },
    { label: 'B2 server-side encryption', url: 'https://www.backblaze.com/docs/cloud-storage-server-side-encryption' },
    { label: 'B2 S3-compatible API', url: 'https://www.backblaze.com/docs/cloud-storage-s3-compatible-api' },
    { label: 'B2 file versions through the S3 API', url: 'https://www.backblaze.com/docs/cloud-storage-s3-compatible-api-bucket-versions' },
    { label: 'B2 Object Lock', url: 'https://www.backblaze.com/docs/cloud-storage-object-lock' },
    { label: 'B2 application keys', url: 'https://www.backblaze.com/docs/cloud-storage-application-keys' },
    { label: 'B2 data regions', url: 'https://www.backblaze.com/docs/cloud-storage-data-regions' },
  ],
};
