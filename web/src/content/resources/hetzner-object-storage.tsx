import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const hetznerObjectStorage: Article = {
  slug: 'harbr-one-vs-hetzner-object-storage',
  competitor: 'Hetzner Object Storage',
  title: 'harbr.one vs Hetzner Object Storage for backups',
  description: 'Hetzner Object Storage is hard to beat on price per terabyte. But it has no default encryption and project-wide keys. When harbr.one is the better fit.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Pricing', harbor: harborPrice(), them: '€6.49 a month including 1 TB of storage and 1 TB of downloads (excl. VAT)' },
    { label: 'Free to start', harbor: HARBOR.free, them: 'No free tier; account verification may be required' },
    { label: 'Minimum charge', harbor: 'None', them: '€6.49 a month while any bucket exists, even an empty one' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'None by default; only customer-provided keys (SSE-C) per upload' },
    { label: 'Per-server keys', harbor: 'One click: read-only or read/write, optional expiry', them: 'Keys reach every bucket in the project; narrowing needs bucket policies' },
    { label: 'Versioning, Object Lock', harbor: 'Not available', them: 'Available' },
    { label: 'Locations', harbor: 'One endpoint', them: 'Falkenstein, Nuremberg, Helsinki (EU only)' },
    { label: 'Redundancy', harbor: HARBOR.durability, them: 'Erasure-coded in a single data centre per bucket' },
  ],
  costs: [{ gb: 100, them: '€6.49' }, { gb: 500, them: '€6.49' }, { gb: 1000, them: '€6.49' }, { gb: 2000, them: 'about €12.75' }],
  costNote: 'Hetzner: €6.49 including 1 TB, then about €6.26 per TB; 1 TB of downloads a month included.',
  chooseHarbor: [
    'You want encryption at rest without managing SSE-C keys in every backup job.',
    'You want a separate, read-only or expiring key per server without writing bucket policies.',
    'You store up to 500 GB: €2.99 a month plus VAT instead of €6.49, and anything under 256 MB is free.',
  ],
  chooseThem: [
    'Price per terabyte is what matters most: 1 TB with 1 TB of downloads for €6.49 is very low.',
    'Your servers are at Hetzner in the EU and you want backups in the same network.',
    'You need Object Lock and versioning.',
  ],
  body: (
    <>
      <p>Hetzner Object Storage is, plainly, very good value. €6.49 a month buys 1 TB of storage and 1 TB of outbound traffic, requests are free, and extra storage costs about €6.26 per TB-month. If the only question is the price of a terabyte, Hetzner is near the bottom of the market and this page will not pretend otherwise. The differences are in what you get by default.</p>

      <h2>No encryption unless you bring it</h2>
      <p>Hetzner's FAQ is direct: "There is no default data-at-rest encryption of objects." You can encrypt with customer-provided keys (SSE-C), which means every upload and download must send the key, and copying SSE-C objects is not supported. Most backup tools in Coolify or Dokploy do not set SSE-C at all, so in practice database dumps sit unencrypted unless the tool encrypts them first.</p>
      <p>On harbr.one every file's contents and name are encrypted with keys unique to your account before they reach the storage provider. Your backup tool does not need to know.</p>

      <h2>Keys are project-wide</h2>
      <p>A Hetzner key pair is valid for every bucket in its project by default. Restricting a key to one bucket, or to read-only access, is done by writing S3 bucket policies, or by placing keys and buckets in separate projects. Key expiry is not documented. That is workable for one administrator, and easy to get wrong across ten servers.</p>
      <p>On harbr.one you create a key per server in one step, choose read only or read and write, optionally set an expiry, and revoke it instantly. Note that a harbr.one key always covers the whole account; separate projects get separate accounts.</p>

      <h2>The €6.49 floor</h2>
      <p>Hetzner charges its base price for every hour in which at least one bucket exists, even if it is empty, capped at €6.49 a month, and there is no free tier. For a small database whose compressed dumps fit in a few hundred megabytes, harbr.one's free 256 MB costs nothing, and up to 500 GB costs €2.99 a month plus VAT.</p>

      <h2>Where Hetzner is better</h2>
      <p>Besides price, Hetzner offers versioning and Object Lock, so backups can be made undeletable for a period, which harbr.one cannot. Its data stays in EU data centres, which some teams require. If your servers already run at Hetzner and you are comfortable encrypting backups yourself, for example with restic, Hetzner Object Storage is a strong choice.</p>
      <p>A note on Hetzner Storage Box, which many people use for backups: it is cheap and offers snapshots, but it speaks SFTP, SMB, WebDAV and Borg, not S3, so Coolify and Dokploy cannot use it as an S3 destination.</p>

      <h2>The short version</h2>
      <p>Optimising purely for cost per terabyte in the EU, with your own encryption? Hetzner. Want encryption, per-server keys and a free start without writing policies or managing SSE-C keys? harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'Hetzner Object Storage pricing', url: 'https://www.hetzner.com/storage/object-storage/pricing/' },
    { label: 'Hetzner Object Storage overview', url: 'https://docs.hetzner.com/storage/object-storage/overview' },
    { label: 'Hetzner Object Storage FAQ (encryption, redundancy)', url: 'https://docs.hetzner.com/storage/object-storage/faq/general/' },
    { label: 'Hetzner Object Storage: supported actions', url: 'https://docs.hetzner.com/storage/object-storage/supported-actions' },
    { label: 'Hetzner Object Storage: S3 credentials', url: 'https://docs.hetzner.com/storage/object-storage/faq/s3-credentials' },
    { label: 'Hetzner fraud prevention and verification', url: 'https://docs.hetzner.com/general/security-and-identify/fraud-prevention-faq/' },
    { label: 'Hetzner Storage Box', url: 'https://www.hetzner.com/storage/storage-box/' },
    { label: 'Hetzner: which storage is right for me', url: 'https://docs.hetzner.com/storage/general/which-storage-is-right-for-me/' },
  ],
};
