import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const googleCloudStorage: Article = {
  slug: 'harbr-one-vs-google-cloud-storage',
  competitor: 'Google Cloud Storage',
  title: 'harbr.one vs Google Cloud Storage for server backups',
  description: 'Google Cloud Storage suits teams on Google Cloud. Elsewhere: S3 through a side door, $0.12/GB restores and deleted backups billed for a week.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$0.02 per GiB a month, plus operations and downloads' },
    { label: 'Free to start', harbor: HARBOR.free, them: '5 GB free in three US regions; $300 trial credit, card required' },
    { label: 'Restoring your backups', harbor: 'Free', them: '100 GB a month free, then $0.12 per GiB' },
    { label: 'Deleted backups', harbor: 'Gone, and no longer billed', them: 'Kept, and billed, for 7 more days by default' },
    { label: 'Works with S3 backup tools', harbor: 'Yes, it is S3', them: 'Through a compatibility layer that works with "some" S3 tools' },
    { label: 'A key for each server', harbor: 'One click', them: 'A service account, a role, then a key' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (retention locks, versioning)' },
  ],
  costs: [{ gb: 100, them: '$1.86' }, { gb: 500, them: '$9.31' }, { gb: 1000, them: '$18.63' }, { gb: 2000, them: '$37.25' }],
  costNote: 'Google: Standard storage in us-central1 at $0.02 per GiB, converted to GB, before the 5 GB free allowance, operations and downloads; restoring 1 TB adds about $108.',
  chooseHarbor: [
    'Your backup tool expects S3 and you want it to just work.',
    'You want restores that cost nothing extra and a bill that cannot run away.',
    'You keep a few hundred gigabytes: 500 GB is €2.99 a month plus VAT, against about $9.31 on Google before downloads.',
  ],
  chooseThem: [
    'You store well under 150 GB and rarely restore: Google\'s per-GB price is then lower than €2.99.',
    'Your servers already run on Google Cloud.',
    'You need backups that nobody can delete for a set time, or copies in several regions.',
  ],
  body: (
    <>
      <p>Google Cloud Storage is excellent if your servers run on Google Cloud. Point Coolify or Dokploy at it from anywhere else and three things get in the way: it is not really S3, restores are expensive, and deleted backups keep costing money for a week.</p>

      <h2>S3 through a side door</h2>
      <p>Google's storage has its own language. It also understands S3 requests, but Google itself says this works with "some" S3 tools. Usually that is enough, until a tool does something less common. Getting a key takes three steps: a service account, a role, then the key.</p>

      <h2>What a restore costs</h2>
      <p>After 100 GB a month, downloads cost $0.12 per GiB. Restoring 1 TB of backups adds about $108 to that month.</p>
      <p className="note">On harbr.one you pay for space only. Restores are free.</p>

      <h2>Deleted, but still billed</h2>
      <p>By default Google keeps deleted files for 7 more days and bills you for them. If your backups rotate nightly, you pay for an extra week of backups you already deleted, unless you know to switch it off. On harbr.one a deleted backup is gone and stops counting straight away.</p>

      <h2>Where Google is better</h2>
      <p>Google can lock backups so they cannot be deleted, keep copies across regions and offers a formal uptime guarantee. harbr.one keeps one copy and has no lock.</p>

      <h2>The short version</h2>
      <p>On Google Cloud already? Use Cloud Storage. Backing up servers anywhere else with tools that expect S3? harbr.one just works, with free restores and a fixed price.</p>
    </>
  ),
  sources: [
    { label: 'Cloud Storage pricing', url: 'https://cloud.google.com/storage/pricing' },
    { label: 'Google Cloud free features', url: 'https://docs.cloud.google.com/free/docs/free-cloud-features' },
    { label: 'Cloud Storage interoperability with S3 tools', url: 'https://docs.cloud.google.com/storage/docs/interoperability' },
    { label: 'HMAC keys', url: 'https://docs.cloud.google.com/storage/docs/authentication/hmackeys' },
    { label: 'Soft delete', url: 'https://docs.cloud.google.com/storage/docs/soft-delete' },
    { label: 'Bucket Lock and retention', url: 'https://docs.cloud.google.com/storage/docs/bucket-lock' },
    { label: 'Encryption options', url: 'https://docs.cloud.google.com/storage/docs/encryption' },
    { label: 'Storage classes, durability and SLA', url: 'https://docs.cloud.google.com/storage/docs/storage-classes' },
    { label: 'Cloud Billing budgets', url: 'https://docs.cloud.google.com/billing/docs/how-to/budgets' },
    { label: 'Coolify: S3 storage providers', url: 'https://coolify.io/docs/knowledge-base/s3/introduction' },
    { label: 'Dokploy: S3 destinations', url: 'https://docs.dokploy.com/docs/core/aws-s3' },
  ],
};
