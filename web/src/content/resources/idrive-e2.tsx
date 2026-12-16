import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const idriveE2: Article = {
  slug: 'harbr-one-vs-idrive-e2',
  competitor: 'IDrive e2',
  title: 'harbr.one vs IDrive e2 for server backups',
  description: 'IDrive e2 is $6 per TB, but it bills at least 1 TB, encryption is a per-bucket choice and signup needs phone verification. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$6 per TB-month pay as you go; yearly plans cheaper' },
    { label: 'Minimum charge', harbor: 'None; 256 MB free', them: '1 TB a month ($6), whatever you store' },
    { label: 'Free to start', harbor: HARBOR.free, them: '10 GB free trial' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: 'Free up to 3× your stored data per month, then $0.01 per GB' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Per-bucket option when you create the bucket' },
    { label: 'Per-server keys', harbor: 'Read-only or read/write, optional expiry, revoke in one click', them: 'Read/write, read-only or upload-only, per bucket, with expiry' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'Available (chosen at bucket creation)' },
    { label: 'Signup', harbor: 'Invite and Google sign-in', them: 'Phone verification by one-time code' },
  ],
  costs: [{ gb: 100, them: '$6.00' }, { gb: 500, them: '$6.00' }, { gb: 1000, them: '$6.00' }, { gb: 2000, them: '$12.00' }],
  costNote: 'IDrive: pay as you go with a 1 TB minimum; yearly plans cost less. Downloads up to three times your stored data are free.',
  chooseHarbor: [
    'You store well under 1 TB: 500 GB on harbr.one is €2.99 a month plus VAT, not a full terabyte at $6.',
    'You want encryption without having to remember a checkbox on every bucket.',
    'You would rather not hand over a phone number to get started.',
  ],
  chooseThem: [
    'You store a terabyte or more and $6 per TB is the deciding number.',
    'You need Object Lock, or upload-only keys so a server can write backups but never delete them.',
    'You want a choice of 15 regions.',
  ],
  body: (
    <>
      <p>IDrive e2 is one of the cheapest S3-compatible services: $6 per TB a month pay as you go, less on yearly plans, no request fees and free downloads up to three times what you store. Coolify lists it. Its feature list is long, too. The differences with harbr.one are in minimums and defaults.</p>

      <h2>A 1 TB floor</h2>
      <p>IDrive's pricing FAQ is explicit: pay-as-you-go accounts pay a minimum of $6 for 1 TB, and if you store less you are still charged for the whole terabyte. For a few databases whose compressed dumps add up to 100 GB, that is $6 a month for 100 GB. On harbr.one those 100 GB fit the 500 GB plan, €2.99 a month plus VAT, and anything under 256 MB is free.</p>

      <h2>Encryption is a checkbox</h2>
      <p>On IDrive e2, default encryption is something you enable per bucket when you create it, marked "recommended". Leave it unticked and that bucket's backups are stored unencrypted. On harbr.one there is no checkbox: every file's contents and name are encrypted with keys unique to your account before reaching the storage provider. Neither service is end-to-end; for that, encrypt before upload.</p>

      <h2>Keys: IDrive is ahead</h2>
      <p>IDrive e2's access keys are well designed: an expiry date, a choice of read and write, read only or upload only, and limits to specific buckets. Upload-only keys are a genuinely good idea for backups, because a compromised server cannot delete its own history. harbr.one keys offer read only or read and write, an optional expiry and instant revocation, and they cover the whole account. On keys, IDrive e2 offers more.</p>

      <h2>Where IDrive e2 is better</h2>
      <p>Price per terabyte at scale, Object Lock with governance and compliance modes, upload-only keys, and 15 regions. harbr.one has no Object Lock and keeps a single copy at its storage provider.</p>

      <h2>The short version</h2>
      <p>Over a terabyte, want Object Lock or upload-only keys: IDrive e2. Smaller data, encryption you cannot forget to enable, and a free start without phone verification: harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'IDrive e2 pricing', url: 'https://www.idrive.com/s3-storage-e2/pricing' },
    { label: 'IDrive e2 pricing FAQ', url: 'https://www.idrive.com/s3-storage-e2/faq-pricing' },
    { label: 'IDrive e2 encryption', url: 'https://www.idrive.com/s3-storage-e2/encryption' },
    { label: 'IDrive e2 bucket FAQ', url: 'https://www.idrive.com/s3-storage-e2/faq-buckets' },
    { label: 'IDrive e2 access keys FAQ', url: 'https://www.idrive.com/s3-storage-e2/faq-access-keys' },
    { label: 'IDrive e2 dashboard FAQ (phone verification)', url: 'https://www.idrive.com/s3-storage-e2/faq-dashboard' },
    { label: 'IDrive e2 S3-compatible API', url: 'https://www.idrive.com/s3-storage-e2/s3-compatible-api' },
    { label: 'IDrive e2 locations', url: 'https://www.idrive.com/s3-storage-e2/locations' },
  ],
};
