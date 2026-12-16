import { formatEuros, MIN_PAID_BLOCKS, monthlyCents, SELF_SERVICE_MAX_BLOCKS } from '@/lib/plans';

/**
 * Harbor's own facts, shared by every comparison so they stay consistent. Change them here.
 * Keep every statement true for the service as deployed today.
 */
export const HARBOR = {
  /** Monthly prices, excluding VAT (added at checkout for the customer's country). */
  price: '€2.99 a month for 500 GB, then €1.49 per extra 250 GB (plus VAT)',
  free: '256 MB free, no card',
  paid: '500 GB to start, then 250 GB at a time',
  billing: 'Storage only; no per-request or download fees',
  minimums: 'None: no minimum storage duration and no deletion fees',
  encryption: 'Always on: contents and names encrypted with keys unique to your account before they reach the storage provider (encryption at rest, not end-to-end)',
  keys: 'Up to 100 per account, each read-only or read/write, optional expiry, instant revocation',
  keyScope: 'Every key reaches the whole account (no per-bucket keys)',
  s3: 'S3 API for backups: buckets, put/get/list/delete, multipart, presigned URLs (7 days max)',
  noFeatures: 'No versioning, Object Lock, lifecycle rules, bucket policies or public buckets',
  durability: 'One copy, at our storage provider',
  access: 'Invite only for now',
} as const;

export const harborPrice = () => HARBOR.price;

/** Monthly price in euros before VAT for storing `gb` gigabytes: the 500 GB plan, then 250 GB steps. */
export const harborMonthly = (gb: number) => formatEuros(monthlyCents(Math.max(MIN_PAID_BLOCKS, Math.ceil(gb / 250))));

/** Up to this many gigabytes an account grows on its own; beyond it after a quick review. */
export const SELF_SERVICE_GB = SELF_SERVICE_MAX_BLOCKS * 250;
