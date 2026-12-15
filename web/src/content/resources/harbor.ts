/**
 * Harbor's own facts, shared by every comparison so they stay consistent. Change them here.
 * Keep every statement true for the service as deployed today.
 */
export const HARBOR = {
  /** Price of one 250 GB block per month, e.g. '$5'. null until blocks go on sale. */
  blockPrice: null as string | null,
  free: '256 MB free, no card',
  paid: '250 GB blocks',
  billing: 'Storage blocks only; no per-request or download fees',
  minimums: 'None: no minimum storage duration and no deletion fees',
  encryption: 'Always on: contents and names encrypted with keys unique to your account before they reach the storage provider (encryption at rest, not end-to-end)',
  keys: 'Up to 100 per account, each read-only or read/write, optional expiry, instant revocation',
  keyScope: 'Every key reaches the whole account (no per-bucket keys)',
  s3: 'S3 API for backups: buckets, put/get/list/delete, multipart, presigned URLs (7 days max)',
  noFeatures: 'No versioning, Object Lock, lifecycle rules, bucket policies or public buckets',
  durability: 'Single copy at the storage provider; no multi-region replication',
  access: 'Invite only for now',
} as const;

export const harborPrice = () => (HARBOR.blockPrice ? `${HARBOR.blockPrice} per 250 GB block per month` : 'Announced when paid blocks go on sale');
