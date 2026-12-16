import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const storj: Article = {
  slug: 'harbr-one-vs-storj',
  competitor: 'Storj',
  title: 'harbr.one vs Storj for S3 backups',
  description: 'Storj promises end-to-end encryption, but its S3 gateway decrypts for you, and a $5 minimum and a 30-day rule apply. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$7 per TB a month, plus $7 per TB downloaded' },
    { label: 'Free to start', harbor: HARBOR.free, them: '30-day free trial, no card' },
    { label: 'Minimum charge', harbor: 'None', them: '$5 a month' },
    { label: 'Deleting a backup early', harbor: 'Free', them: 'Billed as if kept 30 days' },
    { label: 'Restoring your backups', harbor: 'Free', them: '$7 per TB' },
    { label: 'Encryption over S3', harbor: 'At rest, keys unique to your account', them: 'At rest; the S3 gateway decrypts for you' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (Object Lock)' },
  ],
  costs: [{ gb: 100, them: '$5.00' }, { gb: 500, them: '$5.00' }, { gb: 1000, them: '$7.00' }, { gb: 2000, them: '$14.00' }],
  costNote: 'Storj: Standard tier at $7 per TB with a $5 monthly minimum, before download fees ($7 per TB); files deleted within 30 days are billed for the full 30.',
  chooseHarbor: [
    'You keep a week or two of nightly backups and do not want to pay for 30 days of each.',
    'You store under about 700 GB, where Storj\'s $5 minimum applies: harbr.one\'s 500 GB plan is €2.99 plus VAT.',
    'You want restores that cost nothing.',
  ],
  chooseThem: [
    'You can use Storj\'s own app, which keeps encryption fully on your side.',
    'You need Object Lock or versioning.',
    'You store many terabytes and $7 per TB decides it.',
  ],
  body: (
    <>
      <p>Storj spreads your data across thousands of independent computers and is known for encryption that stays on your side. Both are true with its own app. But Coolify, Dokploy and other backup tools connect through Storj's S3 gateway, and that changes things.</p>

      <h2>Encryption depends on how you connect</h2>
      <p>Through the S3 gateway, Storj holds what it needs to decrypt your data and does it for you; Storj documents this openly. So over S3, Storj and harbr.one are in a similar place: encrypted at rest, readable by the service while it handles your request. For fully private backups on either, use a backup tool that encrypts before uploading.</p>

      <h2>Minimums that hit nightly backups</h2>
      <p>Storj charges at least $5 a month, so 100 GB of backups costs $5 although the usage is about $1.40. On harbr.one it fits the 500 GB plan, €2.99 a month plus VAT. Storj also bills every file for at least 30 days: delete a nightly backup after a week and you pay for the other 23 days. On harbr.one, deleting a backup frees the space at once.</p>

      <h2>Where Storj is better</h2>
      <p>At many terabytes, $7 per TB is inexpensive, and data spread across many locations is a durability story harbr.one does not have: harbr.one keeps one copy. Storj can also lock backups against deletion.</p>

      <h2>The short version</h2>
      <p>Large archives, or using Storj's own app? Storj. Nightly backups rotated weekly, with free restores and no minimums? harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'Storj pricing and FAQ', url: 'https://www.storj.io/pricing' },
    { label: 'Storj-managed vs user-managed encryption', url: 'https://storj.dev/learn/concepts/encryption-key/storj-vs-user-managed-encryption' },
    { label: 'Design decision: server-side encryption in the hosted gateway', url: 'https://storj.dev/learn/concepts/encryption-key/design-decision-server-side-encryption' },
    { label: 'Storj S3-compatible gateway', url: 'https://storj.dev/dcs/api/s3/s3-compatible-gateway' },
    { label: 'Storj S3 compatibility', url: 'https://storj.dev/dcs/api/s3/s3-compatibility' },
    { label: 'Storj Object Lock', url: 'https://storj.dev/dcs/buckets/object-lock' },
    { label: 'Storj access grants and credentials', url: 'https://storj.dev/dcs/access' },
    { label: 'Coolify: S3 storage providers', url: 'https://coolify.io/docs/knowledge-base/s3/introduction' },
  ],
};
