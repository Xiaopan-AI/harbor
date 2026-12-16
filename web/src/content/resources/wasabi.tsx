import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const wasabi: Article = {
  slug: 'harbr-one-vs-wasabi',
  competitor: 'Wasabi',
  title: 'harbr.one vs Wasabi for nightly database backups',
  description: 'Wasabi bills at least 1 TB a month and charges 90 days for every file, even ones deleted sooner. For rotating backups that adds up. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$7.99 per TB a month' },
    { label: 'Minimum charge', harbor: 'None; 256 MB free', them: '1 TB a month ($7.99), whatever you store' },
    { label: 'Deleting a backup early', harbor: 'Free', them: 'Billed as if kept 90 days' },
    { label: 'Free to start', harbor: HARBOR.free, them: '30-day trial' },
    { label: 'Restoring your backups', harbor: 'Free', them: 'Free while monthly downloads stay at or below what you store' },
    { label: 'Encryption', harbor: 'Always on', them: 'Always on' },
    { label: 'A key for each server', harbor: 'One click', them: 'A sub-user and a permissions policy, then keys' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (Object Lock)' },
  ],
  costs: [{ gb: 100, them: '$7.99' }, { gb: 500, them: '$7.99' }, { gb: 1000, them: '$7.99' }, { gb: 2000, them: '$15.98' }],
  costNote: 'Wasabi: pay as you go with a 1 TB minimum, before the 90-day minimum storage charge, which brings 1 TB rotated after 30 days to about $23.81.',
  chooseHarbor: [
    'You keep less than 90 days of backups and do not want to pay for 90 days of each.',
    'You store well under 1 TB: 500 GB on harbr.one is €2.99 a month plus VAT, not a full terabyte at $7.99.',
    'You want a key per server without writing permission policies.',
  ],
  chooseThem: [
    'You keep backups for 90 days or more and store over a terabyte.',
    'You need backups that nobody can delete for a set time (Object Lock).',
    'You want a choice of 16 regions worldwide.',
  ],
  body: (
    <>
      <p>Wasabi's pitch is simple: $7.99 per TB a month, with no fees for downloads or requests, and Coolify supports it. Two billing rules, both clearly documented, change the sums for the most common setup: nightly backups kept for a week or a month.</p>

      <h2>Every file is billed for 90 days</h2>
      <p>Delete a file on Wasabi before it is 90 days old and you still pay for the rest of the 90 days. Keep 30 days of nightly backups and you pay for each one three times over. For 1 TB of backups that comes to about $23.81 a month. On harbr.one, 1 TB is €5.97 a month plus VAT, and a deleted backup stops counting at once.</p>

      <h2>You pay for a terabyte either way</h2>
      <p>Wasabi bills at least 1 TB a month. If your backups add up to 100 GB, that is about $9.36 a month with the 90-day rule. On harbr.one they fit the 500 GB plan, €2.99 a month plus VAT, which is plenty for most people.</p>

      <h2>Where Wasabi is better</h2>
      <p>For large archives kept 90 days or longer, the minimums stop mattering and $7.99 per TB is competitive. Wasabi can lock backups against deletion, offers 16 regions and has years of track record. harbr.one keeps one copy and has no lock.</p>

      <h2>The short version</h2>
      <p>Long retention, over a terabyte, need a lock? Wasabi. Nightly backups rotated within weeks, smaller amounts, keys in one click? harbr.one.</p>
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
