import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const amazonS3: Article = {
  slug: 'harbr-one-vs-amazon-s3',
  competitor: 'Amazon S3',
  title: 'harbr.one vs Amazon S3 for database backups',
  description: 'Amazon S3 is the standard, and it bills like one: per request, per GB downloaded, with no spending cap. Here is when a simpler backup target wins.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '$0.023 per GB-month (S3 Standard, us-east-1), plus requests and downloads' },
    { label: 'Free to start', harbor: HARBOR.free, them: 'Up to $200 in credits on a free plan that closes after 6 months' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: 'First 100 GB a month free across all of AWS, then $0.09 per GB' },
    { label: 'Requests', harbor: 'Not charged', them: '$0.005 per 1,000 uploads and lists; $0.0004 per 1,000 reads' },
    { label: 'Spending cap', harbor: 'Built in: uploads past your storage are refused, never billed', them: 'None. Budgets alert, a few times a day, but do not stop spending' },
    { label: 'Per-server keys', harbor: 'One click: read-only or read/write, optional expiry', them: 'An IAM user, a JSON policy per bucket, then a key; 2 keys per user' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Always on (SSE-S3 by default); KMS and customer keys available' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'Available' },
    { label: 'Durability', harbor: HARBOR.durability, them: '11 nines, data spread across multiple facilities' },
  ],
  costs: [{ gb: 100, them: '$2.30' }, { gb: 500, them: '$11.50' }, { gb: 1000, them: '$23.00' }, { gb: 2000, them: '$46.00' }],
  costNote: 'Amazon S3: S3 Standard in us-east-1, before request and download charges; restoring 1 TB adds about $81.',
  chooseHarbor: [
    'You back up databases from Coolify, Dokploy or cron jobs and want one endpoint and one key per server.',
    'You want a fixed bill: no request charges, no download charges, nothing to monitor.',
    'You store hundreds of gigabytes: 500 GB is €2.99 a month plus VAT, against $11.50 on S3 Standard before downloads.',
    'You would rather not learn IAM policies to give a server access to one bucket.',
  ],
  chooseThem: [
    'You store well under 150 GB and rarely restore: per-GB storage then costs less than harbr.one\'s €2.99 starting plan.',
    'You need Object Lock or versioning for ransomware protection or compliance.',
    'You need multi-facility durability guarantees and an SLA.',
    'Your servers already run on AWS, where traffic to S3 in the same region avoids internet egress.',
    'You need lifecycle rules that move old backups to Glacier automatically.',
  ],
  body: (
    <>
      <p>Amazon S3 defined the API every backup tool speaks, and nothing on this page argues it is a bad storage system. It is a large, general-purpose one, priced for every workload at once. For the narrow job of holding nightly database dumps, most of that machinery shows up as complexity and as line items.</p>

      <h2>The restore is the expensive month</h2>
      <p>Storing backups on S3 is cheap: 100 GB in S3 Standard is about $2.30 a month in us-east-1. The bill changes the month you need the backups. AWS gives 100 GB of internet downloads a month free, shared across your whole AWS account, then charges $0.09 per GB.</p>
      <p>Take 1 TB of backups. In a quiet month that is about $23.64 on S3 Standard, including the requests from 30 nightly uploads. In the month you restore the full terabyte, it is about $104.64, because 900 GB of the download is billed at $0.09. The cheaper storage classes do not help: Standard-IA comes to about $104.80 that month because it adds a retrieval fee, and Glacier Instant Retrieval about $126.44 because each nightly dump is billed for its 90-day minimum.</p>
      <p className="note">On harbr.one you pay for storage only. Downloading your own backups, even all of them, adds nothing to the bill.</p>

      <h2>No ceiling on the bill</h2>
      <p>AWS Budgets can email you when spending passes a threshold, but it does not stop S3 from accruing charges, and AWS notes its data refreshes up to three times a day, so costs can run before you are told. A misconfigured backup job that re-uploads in a loop, or a key that leaks, is billed as it happens.</p>
      <p>harbr.one works the other way round. Your storage is the space you pay for. When an upload would go past them it is refused with a <code>QuotaExceeded</code> error, and reading and deleting keep working. A runaway job can fill your space; it cannot raise your bill.</p>

      <h2>One key per server, without IAM</h2>
      <p>Good practice is one credential per server, limited to what that server needs. On AWS that means creating an IAM user, writing a policy that grants <code>s3:ListBucket</code> on the bucket and object actions on <code>bucket/*</code>, attaching it, then creating an access key. Each IAM user can hold two keys, and AWS itself warns that long-term access keys are a security risk and recommends roles instead, which most self-hosted backup tools cannot use.</p>
      <p>On harbr.one you open Access keys, give the key a label, choose read and write or read only, optionally an expiry, and copy the secret. Revoking it takes effect on the next request. The trade-off is scope: a harbr.one key reaches every bucket in the account, so give separate projects separate accounts if they must not see each other.</p>

      <h2>Encryption: similar, honestly</h2>
      <p>Since January 2023 S3 encrypts every new object at rest by default, so this is not where S3 falls short. harbr.one encrypts file contents and names with keys unique to your account before they reach the storage provider underneath. Neither is end-to-end encryption: in both cases the service can read what you upload. If that matters, encrypt before uploading; restic and Kopia do it by default.</p>

      <h2>Where S3 is clearly better</h2>
      <p>S3 offers versioning and Object Lock, which can make backups undeletable for a set period, a real defence against ransomware that steals your credentials. It stores data across multiple facilities with eleven nines of designed durability and an availability SLA. harbr.one keeps a single copy at its storage provider and offers neither versioning nor Object Lock. If your backups are your only copy of something irreplaceable, keep a second copy somewhere else whichever service you choose.</p>

      <h2>The short version</h2>
      <p>If you already live in AWS, need compliance features, or want lifecycle rules, use S3. If you run a few servers on Coolify, Dokploy or a VPS and want a backup target with a fixed price, free restores and one-click keys, harbr.one is built for exactly that and nothing more.</p>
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
