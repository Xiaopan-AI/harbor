import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const wasabi: Article = {
  slug: 'harbr-one-vs-wasabi',
  competitor: 'Wasabi',
  title: 'harbr.one vs Wasabi for nightly database backups',
  description: 'Wasabi bills at least 1 TB a month and charges 90 days for every object, even ones deleted sooner. For rotating backups that adds up. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$7.99 per TB-month, pay as you go' },
    { label: 'Minimum charge', harbor: 'None; 256 MB free', them: '1 TB a month ($7.99), whatever you store' },
    { label: 'Minimum storage duration', harbor: 'None', them: '90 days; deleting or overwriting earlier bills the remaining days' },
    { label: 'Free to start', harbor: HARBOR.free, them: '30-day trial (100 GB, or 10 GB with a free email address)' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: 'Free if monthly downloads stay at or below your stored volume' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Always on (AES-256)' },
    { label: 'Per-server keys', harbor: 'One click: read-only or read/write, optional expiry', them: 'Sub-users with an IAM policy per bucket, then keys' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'Available (Object Lock only at bucket creation)' },
  ],
  costs: [{ gb: 100, them: '$7.99' }, { gb: 500, them: '$7.99' }, { gb: 1000, them: '$7.99' }, { gb: 2000, them: '$15.98' }],
  costNote: 'Wasabi: pay as you go with a 1 TB minimum, before the 90-day minimum storage charge, which brings 1 TB rotated after 30 days to about $23.81.',
  chooseHarbor: [
    'You keep less than 90 days of backups and do not want to pay for 90 days of each one.',
    'You store well under 1 TB: 500 GB on harbr.one is €2.99 a month plus VAT, not a full terabyte at $7.99.',
    'You want per-server keys without writing IAM policies.',
  ],
  chooseThem: [
    'You keep backups for 90 days or more and store over a terabyte.',
    'You need Object Lock to make backups immutable.',
    'You want a choice of 16 regions worldwide.',
  ],
  body: (
    <>
      <p>Wasabi's pitch is simple: $7.99 per TB a month, with no fees for downloads or API requests. Its storage is encrypted at rest by default and Coolify lists it. Two billing rules, both clearly documented, change the arithmetic for the most common backup pattern: nightly database dumps kept for a week or a month.</p>

      <h2>Every object is billed for 90 days</h2>
      <p>On pay-as-you-go, Wasabi has a 90-day minimum storage duration. Delete an object earlier, or overwrite it, and you are charged "Timed Deleted Storage" for the remaining days. A backup job that keeps 30 days of nightly dumps therefore pays for each dump for 90 days, roughly three times the data it actually keeps.</p>
      <p>Worked through for 1 TB of backups rotated after 30 days: about $7.99 for the active terabyte plus about $15.82 in deleted-storage charges, around $23.81 a month. On harbr.one, 1 TB costs €5.97 a month plus VAT, and a deleted backup stops counting immediately; there is no minimum duration and no deletion charge.</p>

      <h2>The 1 TB floor</h2>
      <p>Wasabi charges for at least 1 TB of active storage each month. If your compressed dumps add up to 100 GB, you still pay $7.99, and the 90-day rule adds about $1.37 on top, roughly $9.36 a month. On harbr.one those 100 GB fit the 500 GB plan, €2.99 a month plus VAT.</p>

      <h2>"Free" downloads, with a guideline</h2>
      <p>Wasabi does not charge for downloads as long as your monthly egress stays at or below your stored volume, and reserves the right to limit or suspend accounts that regularly exceed it. A full restore of everything you store sits right at that line. harbr.one does not charge for downloads.</p>

      <h2>Keys need IAM</h2>
      <p>Wasabi uses an AWS-style IAM model. To give a server access to one bucket you create a sub-user, attach a policy limited to that bucket, then create keys for it. On harbr.one you create a key per server in one dialog, read only or read and write, with an optional expiry, and revoke it instantly. A harbr.one key does reach the whole account rather than one bucket.</p>

      <h2>Where Wasabi is better</h2>
      <p>For larger archives kept 90 days or longer, $7.99 per TB is competitive and the minimums stop mattering. Wasabi supports versioning and Object Lock, offers 16 regions, and has years of operating history. harbr.one has neither versioning nor Object Lock and keeps a single copy at its storage provider.</p>

      <h2>The short version</h2>
      <p>Long retention, over a terabyte, need for Object Lock: Wasabi. Short rotations, smaller data sets, and keys without IAM: harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'Wasabi pricing', url: 'https://wasabi.com/pricing' },
    { label: 'Wasabi pricing FAQ', url: 'https://wasabi.com/pricing/faq' },
    { label: 'How Wasabi\'s minimum storage duration works', url: 'https://docs.wasabi.com/docs/how-does-wasabis-minimum-storage-duration-policy-work' },
    { label: 'Interpreting a pay-as-you-go invoice', url: 'https://docs.wasabi.com/docs/how-do-i-interpret-the-charges-on-my-pay-go-pricing-model-invoice' },
    { label: 'Wasabi free trial', url: 'https://wasabi.com/try-free' },
    { label: 'How secure is my data (encryption)', url: 'https://docs.wasabi.com/docs/how-secure-is-my-data-1' },
    { label: 'Separating access at bucket level', url: 'https://docs.wasabi.com/docs/how-to-separate-access-at-a-bucket-level' },
    { label: 'Wasabi Object Lock', url: 'https://docs.wasabi.com/docs/object-locking' },
    { label: 'Wasabi storage regions', url: 'https://docs.wasabi.com/docs/service-urls-for-wasabis-storage-regions' },
  ],
};
