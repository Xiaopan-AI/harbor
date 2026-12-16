import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const googleCloudStorage: Article = {
  slug: 'harbr-one-vs-google-cloud-storage',
  competitor: 'Google Cloud Storage',
  title: 'harbr.one vs Google Cloud Storage for server backups',
  description: 'Google Cloud Storage speaks S3 only through an interoperability layer, charges $0.12/GB to download and keeps deleted backups billable for 7 days by default.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$0.02 per GiB-month (Standard, us-central1), plus operations and downloads' },
    { label: 'Free to start', harbor: HARBOR.free, them: '5 GB-months always free in three US regions; $300 trial credit for 90 days, card required' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: '100 GB a month free from North America, then $0.12 per GiB' },
    { label: 'Deleted backups', harbor: 'Gone, and no longer billed', them: 'Soft delete is on by default: kept, and billed, for 7 more days' },
    { label: 'Spending cap', harbor: 'Built in: uploads past your storage are refused, never billed', them: 'Budgets alert only; the first alert can take hours' },
    { label: 'S3 compatibility', harbor: 'Native S3 endpoint', them: 'XML API with HMAC keys; Google says it works with "some" S3 tools' },
    { label: 'Per-server keys', harbor: 'One click: read-only or read/write, optional expiry', them: 'A service account, a bucket IAM role, then an HMAC key (10 per account)' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Always on; customer-managed keys available' },
    { label: 'Versioning, retention lock', harbor: 'Not available', them: 'Available' },
  ],
  costs: [{ gb: 100, them: '$1.86' }, { gb: 500, them: '$9.31' }, { gb: 1000, them: '$18.63' }, { gb: 2000, them: '$37.25' }],
  costNote: 'Google: Standard storage in us-central1 at $0.02 per GiB, converted to GB, before the 5 GB free allowance, operations and downloads; restoring 1 TB adds about $108.',
  chooseHarbor: [
    'Your backup tool only speaks S3 and you want a native S3 endpoint, not an interoperability layer.',
    'You want deleting an old backup to stop its charges straight away.',
    'You want restores that cost nothing extra and a bill that cannot run away.',
    'You store hundreds of gigabytes: 500 GB is €2.99 a month plus VAT, against about $9.31 in Standard storage before downloads.',
  ],
  chooseThem: [
    'You store well under 150 GB and rarely restore: per-GB storage then costs less than harbr.one\'s €2.99 starting plan.',
    'Your workloads already run on Google Cloud and can reach Cloud Storage without internet egress.',
    'You need bucket retention locks, versioning or customer-managed encryption keys.',
    'You need multi-region storage with Google\'s SLA.',
  ],
  body: (
    <>
      <p>Google Cloud Storage is excellent object storage, priced and shaped for teams that run on Google Cloud. If you are pointing Coolify, Dokploy or restic at it from a VPS elsewhere, three things stand out: the S3 support is a compatibility layer, downloads are among the most expensive of the big clouds, and deleted backups keep costing money for a week.</p>

      <h2>S3, but through a side door</h2>
      <p>Cloud Storage's own API is not S3. Its XML API accepts S3-style requests signed with HMAC keys, and Google describes it as working with "some tools and libraries" built for S3, without listing them. Coolify's S3 documentation does not list Google Cloud Storage among its providers; Dokploy does document it. Most of the time the XML API is close enough for put, get and list, but you find the edges when a tool uses something less common.</p>
      <p>Credentials take three steps: create a service account, grant it a role on the bucket, then create an HMAC key for it, up to ten per service account. It is cleaner than AWS policy JSON, but it is still three concepts for one key.</p>

      <h2>What a restore costs</h2>
      <p>Storage is cheap: 100 GiB of Standard storage in us-central1 is $2 a month. Downloads to the internet cost $0.12 per GiB for the first 10 TiB, after an always-free 100 GB a month from North America. A full restore of 1 TB of backups therefore comes to about $108 in egress alone, and the month totals about $128.64 with storage and operations. The colder classes do not help with nightly backups: Nearline adds a retrieval fee, and Coldline bills each nightly dump for 90 days.</p>
      <p className="note">On harbr.one you pay for storage only. Downloading your backups adds nothing.</p>

      <h2>Soft delete keeps the meter running</h2>
      <p>Since soft delete arrived, it is enabled by default on every bucket with a 7-day retention, and soft-deleted objects keep accruing storage charges until it ends. For rotating nightly dumps that means you pay for roughly a week of backups you already deleted: about 21 GB-months extra on a 3 GB nightly dump, 231 GB-months on a 33 GB one. You can turn it off per bucket, but you have to know to.</p>
      <p>When your backup tool deletes an old dump on harbr.one, it is gone and it stops counting against your storage.</p>

      <h2>Where Google Cloud Storage is better</h2>
      <p>It has Object Versioning, bucket retention policies that can be locked irreversibly, per-object retention and event-based holds, customer-managed keys through Cloud KMS, and eleven nines of designed durability with an availability SLA. harbr.one has none of the retention features and keeps a single copy at its storage provider. If you need immutable backups or a compliance story, Google is the better tool.</p>

      <h2>The short version</h2>
      <p>On Google Cloud already, with workloads in the same region? Use Cloud Storage. Backing up servers that live anywhere else, with tools that expect S3? harbr.one gives you a native S3 endpoint, one-click keys, free restores and a bill that cannot surprise you.</p>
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
