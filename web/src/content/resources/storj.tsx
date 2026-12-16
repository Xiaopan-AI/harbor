import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const storj: Article = {
  slug: 'harbr-one-vs-storj',
  competitor: 'Storj',
  title: 'harbr.one vs Storj for S3 backups',
  description: 'Storj markets end-to-end encryption, but its hosted S3 gateway decrypts for you. Plus a $5 minimum and 30-day minimum retention. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$7 per TB-month storage, $7 per TB downloaded (Standard tier)' },
    { label: 'Free to start', harbor: HARBOR.free, them: '30-day free trial, no card' },
    { label: 'Minimum charge', harbor: 'None', them: '$5 a month, and not a usage credit' },
    { label: 'Minimum storage duration', harbor: 'None', them: '30 days; earlier deletion is billed for the rest' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: '$7 per TB' },
    { label: 'Encryption through S3', harbor: 'At rest, keys unique to your account', them: 'Through the hosted S3 gateway, Storj decrypts on your behalf' },
    { label: 'S3 compatibility notes', harbor: 'Backup subset; no lifecycle rules', them: 'No lifecycle API; docs note boto3 (and so aws-cli) issues after 1.35.99' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'Available' },
  ],
  costs: [{ gb: 100, them: '$5.00' }, { gb: 500, them: '$5.00' }, { gb: 1000, them: '$7.00' }, { gb: 2000, them: '$14.00' }],
  costNote: 'Storj: Standard tier at $7 per TB with a $5 monthly minimum, before download fees ($7 per TB); files deleted within 30 days are billed for the full 30.',
  chooseHarbor: [
    'You rotate nightly dumps and do not want to pay for 30 days of every file you delete sooner.',
    'You store under about 700 GB, where Storj\'s $5 monthly minimum applies: harbr.one\'s 500 GB plan is €2.99 plus VAT.',
    'You want restores that cost nothing and plain S3 behaviour from the AWS CLI.',
  ],
  chooseThem: [
    'You can use Storj\'s native client (uplink), which gives true client-side encryption.',
    'You need Object Lock or versioning.',
    'You store many terabytes and $7 per TB-month is the deciding number.',
  ],
  body: (
    <>
      <p>Storj stores data across tens of thousands of independent nodes and is known for client-side encryption. Both are real. But most people pointing Coolify, Dokploy, restic or the AWS CLI at Storj use its hosted S3 gateway, and that changes the picture.</p>

      <h2>The encryption depends on how you connect</h2>
      <p>With Storj's native tools, the encryption passphrase stays with you. Through the hosted S3-compatible gateway, which is what S3 backup tools use, your access grant, including the material needed to decrypt, is registered with Storj's service, encrypted under your S3 access key, and Storj's gateway decrypts data on your behalf. Storj documents this design openly. It means that over S3, Storj and harbr.one sit in a similar place: encrypted at rest, readable by the service while it handles your request. For true end-to-end encryption on either, encrypt before upload, or run Storj's gateway yourself.</p>

      <h2>Minimums that hit backup rotation</h2>
      <p>Storj's Standard tier has a $5 monthly minimum that is not a usage credit, so a 100 GB backup set costs $5 even though its usage is about $1.40. On harbr.one it fits the 500 GB plan, €2.99 a month plus VAT. Objects also have a 30-day minimum retention: delete a nightly dump after 7 days and you pay for the remaining 23. Many backup setups keep only a week or two of dailies.</p>
      <p>harbr.one has no minimum duration and no minimum charge: deleting a backup frees its space immediately, and the first 256 MB is free.</p>

      <h2>Compatibility details</h2>
      <p>Storj's S3 compatibility page lists no lifecycle configuration API (it offers per-object expiry through a metadata header instead), no bucket policies and no ACLs, and notes that only boto3 up to version 1.35.99 works normally, which it says also affects the AWS CLI. Storj is not in Coolify's list of supported S3 providers. harbr.one supports the subset backups use, including multipart uploads and presigned URLs, and works with current versions of the AWS CLI.</p>

      <h2>Where Storj is better</h2>
      <p>At scale, $7 per TB-month is inexpensive, and data spread across many nodes and regions is a durability story harbr.one does not have: harbr.one keeps a single copy at its storage provider. Storj also supports versioning and Object Lock in Governance and Compliance modes. If you can use its native client, you get real client-side encryption.</p>

      <h2>The short version</h2>
      <p>Large archives, native client, need for Object Lock: Storj. Small to medium database backups over plain S3, rotated weekly, with free restores and no minimums: harbr.one.</p>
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
