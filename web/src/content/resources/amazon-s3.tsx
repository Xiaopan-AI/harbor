import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const amazonS3: Article = {
  slug: 'harbr-one-vs-amazon-s3',
  competitor: 'Amazon S3',
  title: 'harbr.one vs Amazon S3 for database backups',
  description: 'Amazon S3 does everything and bills for everything: requests, downloads, no spending cap. For backups you set up once and forget, simpler wins.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$0.023 per GB a month, plus requests and downloads' },
    { label: 'Free to start', harbor: HARBOR.free, them: 'Credits on a free plan that closes after 6 months' },
    { label: 'Restoring your backups', harbor: 'Free', them: 'First 100 GB a month free, then $0.09 per GB' },
    { label: 'Spending cap', harbor: 'Built in: when your space is full, uploads stop and the bill stays the same', them: 'None; budget alerts only' },
    { label: 'A key for each server', harbor: 'One click', them: 'A user and a permissions policy per server' },
    { label: 'Encryption', harbor: 'Always on', them: 'Always on' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (versioning, Object Lock)' },
    { label: 'Copies kept', harbor: HARBOR.durability, them: 'Several facilities, with an uptime guarantee' },
  ],
  costs: [{ gb: 100, them: '$2.30' }, { gb: 500, them: '$11.50' }, { gb: 1000, them: '$23.00' }, { gb: 2000, them: '$46.00' }],
  costNote: 'Amazon S3: S3 Standard in us-east-1, before request and download charges; restoring 1 TB adds about $81.',
  chooseHarbor: [
    'You want to set up backups once and not think about the bill again.',
    'You keep a few hundred gigabytes: 500 GB is €2.99 a month plus VAT, against $11.50 on S3 before downloads.',
    'You want restores that cost nothing extra.',
    'You want a key per server without learning AWS permissions.',
  ],
  chooseThem: [
    'You store well under 150 GB and rarely restore: S3\'s per-GB price is then lower than €2.99.',
    'You need backups that nobody can delete for a set time (Object Lock), for compliance or ransomware protection.',
    'Your servers already run on AWS.',
    'You need copies in several facilities and a formal uptime guarantee.',
  ],
  body: (
    <>
      <p>Amazon S3 is the standard every backup tool speaks, and it can do almost anything. That is also the catch: it bills almost everything separately, and setting it up safely takes some AWS know-how. Nightly backups from Coolify or Dokploy need far less.</p>

      <h2>Cheap to store, expensive to restore</h2>
      <p>Keeping 100 GB on S3 costs about $2.30 a month. Getting it back is what costs: after the first 100 GB a month, downloads are $0.09 per GB. Restoring 1 TB of backups adds about $81 to that month, the month you can least afford surprises.</p>
      <p className="note">On harbr.one you pay for space only. Restoring everything, as often as you need, costs nothing extra.</p>

      <h2>No cap on the bill</h2>
      <p>AWS can email you when spending passes a limit, but it does not stop the spending. A backup job stuck in a loop, or a leaked key, is billed as it happens. On harbr.one, when your space is full, new uploads are refused and everything else keeps working. Your bill stays what you signed up for.</p>

      <h2>A key for each server</h2>
      <p>Giving one server its own key on AWS means creating a user, writing a permissions policy and attaching it. On harbr.one you click Create key, give it a name and paste it into your backup settings.</p>

      <h2>Where S3 is better</h2>
      <p>S3 can lock backups so nobody can delete them for a set time, which protects against ransomware, and it keeps copies in several facilities with a formal uptime guarantee. harbr.one keeps one copy and has no lock. For anything irreplaceable, keep a second copy somewhere else, whichever service you choose.</p>

      <h2>The short version</h2>
      <p>Already on AWS, or need compliance features? Use S3. Want backups you set up once, at a small fixed price, with free restores? That is what harbr.one is for.</p>
    </>
  ),
  sources: [
    { label: 'Amazon S3 pricing', url: 'https://aws.amazon.com/s3/pricing/' },
    { label: 'AWS price list feed for S3 (us-east-1)', url: 'https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/s3/USD/current/s3.json' },
    { label: 'AWS price list feed for data transfer', url: 'https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/datatransfer/USD/current/datatransfer.json' },
    { label: 'AWS Free Tier', url: 'https://aws.amazon.com/free/' },
    { label: 'Amazon S3 storage classes: durability and availability', url: 'https://aws.amazon.com/s3/storage-classes/' },
    { label: 'Amazon S3 encryption', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/UsingEncryption.html' },
    { label: 'S3 Object Lock', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html' },
    { label: 'IAM policy example: read/write access to one bucket', url: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_examples_s3_rw-bucket.html' },
    { label: 'Managing access keys for IAM users', url: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html' },
    { label: 'Managing costs with AWS Budgets', url: 'https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html' },
  ],
};
