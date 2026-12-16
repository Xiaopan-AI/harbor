import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const backblazeB2: Article = {
  slug: 'harbr-one-vs-backblaze-b2',
  competitor: 'Backblaze B2',
  title: 'harbr.one vs Backblaze B2 for database backups',
  description: 'Backblaze B2 is cheap per terabyte, but encryption is opt-in and deleted backups can linger on the bill. When set-and-forget storage is the better fit.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$6.95 per TB a month' },
    { label: 'Free to start', harbor: HARBOR.free, them: 'First 10 GB free' },
    { label: 'Restoring your backups', harbor: 'Free', them: 'Free up to 3× what you store each month, then $0.01 per GB' },
    { label: 'Encryption', harbor: 'Always on, file names included', them: 'Off unless you turn it on for each bucket; file names never encrypted' },
    { label: 'Deleting a backup', harbor: 'Frees the space at once', them: 'Old copies stay, and count, until you set up a cleanup rule' },
    { label: 'A key for each server', harbor: 'One click', them: 'Per bucket or folder, read-only, optional expiry' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (Object Lock)' },
  ],
  costs: [{ gb: 100, them: '$0.63' }, { gb: 500, them: '$3.41' }, { gb: 1000, them: '$6.88' }, { gb: 2000, them: '$13.83' }],
  costNote: 'Backblaze: $6.95 per TB after the first 10 GB; downloads up to three times your stored data are free.',
  chooseHarbor: [
    'You want encryption on from the start, with nothing to remember.',
    'You want deleted backups to stop costing money straight away.',
    'You want to set it up once and forget about it.',
  ],
  chooseThem: [
    'You store a few hundred gigabytes or less: B2\'s per-GB price is then lower than €2.99.',
    'You store many terabytes and price per terabyte decides it.',
    'You need backups that nobody can delete for a set time (Object Lock).',
    'You want keys limited to one bucket, or a choice of US, Canadian or EU regions.',
  ],
  body: (
    <>
      <p>Backblaze B2 is a popular home for server backups, for good reasons: it is cheap per terabyte, restores are mostly free, and Coolify and Dokploy both support it. If you are happy to configure a few things, it is excellent value. Two of those things are easy to miss.</p>

      <h2>Encryption is a setting you have to turn on</h2>
      <p>B2 encrypts only if you switch it on for each bucket, and files uploaded before that stay unencrypted. File names are never encrypted, so a backup called <code>customers-2026-12-16.sql.gz</code> stays readable as a name. On harbr.one every file and its name are encrypted from the start. There is no setting to forget.</p>

      <h2>Deleted backups can linger on the bill</h2>
      <p>When your backup tool deletes an old backup on B2, B2 hides it but keeps the old copy, and you keep paying for it until you set up a cleanup rule in Backblaze's own console. Forget, and every backup you ever deleted piles up. On harbr.one, deleting a backup deletes it.</p>

      <h2>Where B2 is better</h2>
      <p>At small sizes B2 costs less than the €2.99 plan, and at many terabytes it is among the cheapest anywhere. It can lock backups so nobody can delete them, offers keys limited to one bucket, and lets you pick a region. harbr.one keeps one copy and has no lock.</p>

      <h2>The short version</h2>
      <p>Comfortable turning on encryption and setting up cleanup rules? B2 is great value. Want encryption by default, deletes that really delete and nothing to configure? harbr.one.</p>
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
