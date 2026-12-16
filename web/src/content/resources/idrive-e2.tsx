import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const idriveE2: Article = {
  slug: 'harbr-one-vs-idrive-e2',
  competitor: 'IDrive e2',
  title: 'harbr.one vs IDrive e2 for server backups',
  description: 'IDrive e2 is $6 per TB, but bills a full terabyte even if you store less, and encryption is a checkbox on each bucket. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$6 per TB a month; yearly plans cheaper' },
    { label: 'Minimum charge', harbor: 'None; 256 MB free', them: '1 TB a month ($6), whatever you store' },
    { label: 'Free to start', harbor: HARBOR.free, them: '10 GB free trial' },
    { label: 'Restoring your backups', harbor: 'Free', them: 'Free up to 3× what you store each month, then $0.01 per GB' },
    { label: 'Encryption', harbor: 'Always on, nothing to set up', them: 'A checkbox when you create each bucket' },
    { label: 'A key for each server', harbor: 'One click: read-only or read/write, optional expiry', them: 'Per bucket, with expiry; upload-only keys too' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (Object Lock)' },
    { label: 'Signup', harbor: 'Invite and Google sign-in', them: 'Phone verification' },
  ],
  costs: [{ gb: 100, them: '$6.00' }, { gb: 500, them: '$6.00' }, { gb: 1000, them: '$6.00' }, { gb: 2000, them: '$12.00' }],
  costNote: 'IDrive: pay as you go with a 1 TB minimum; yearly plans cost less. Downloads up to three times your stored data are free.',
  chooseHarbor: [
    'You store well under 1 TB: 500 GB on harbr.one is €2.99 a month plus VAT, not a full terabyte at $6.',
    'You want encryption without a checkbox to remember on every bucket.',
    'You would rather not hand over a phone number to get started.',
  ],
  chooseThem: [
    'You store several terabytes and can commit to a yearly plan, which costs less per terabyte.',
    'You need Object Lock, or upload-only keys so a server can add backups but never delete them.',
    'You want a choice of 15 regions.',
  ],
  body: (
    <>
      <p>IDrive e2 is one of the cheapest S3-compatible services: $6 per TB a month, no request fees and mostly free downloads. Coolify supports it. The differences with harbr.one are in minimums and defaults.</p>

      <h2>You pay for a terabyte either way</h2>
      <p>IDrive's pricing FAQ is clear: pay-as-you-go accounts pay for at least 1 TB, whatever they store. If your backups add up to 100 GB, that is still $6 a month. On harbr.one they fit the 500 GB plan, €2.99 a month plus VAT, which is plenty for most people.</p>

      <h2>Encryption is a checkbox</h2>
      <p>On IDrive e2, encryption is an option you tick when you create each bucket. Miss it, and that bucket's backups are stored unencrypted. On harbr.one there is nothing to tick: everything is encrypted, file names included.</p>

      <h2>Where IDrive e2 is better</h2>
      <p>From a terabyte up the two cost about the same, and IDrive's yearly plans cost less. Its keys are more flexible, including upload-only keys that let a server add backups but never delete them, a good idea for backups. It can lock backups against deletion and offers 15 regions. harbr.one keeps one copy and has no lock.</p>

      <h2>The short version</h2>
      <p>Several terabytes on a yearly plan, or need upload-only keys? IDrive e2. Smaller backups, encryption you cannot forget, and a free start without a phone number? harbr.one.</p>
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
