import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const hetznerObjectStorage: Article = {
  slug: 'harbr-one-vs-hetzner-object-storage',
  competitor: 'Hetzner Object Storage',
  title: 'harbr.one vs Hetzner Object Storage for backups',
  description: 'Hetzner Object Storage is good value, but nothing is encrypted unless you do it yourself. When harbr.one is the simpler, cheaper fit for backups.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '€6.49 a month including 1 TB (excl. VAT)' },
    { label: 'Free to start', harbor: HARBOR.free, them: 'No free tier' },
    { label: 'Minimum charge', harbor: 'None', them: '€6.49 a month while any bucket exists, even an empty one' },
    { label: 'Encryption', harbor: 'Always on, nothing to set up', them: 'None by default; you supply your own key with every upload' },
    { label: 'A key for each server', harbor: 'One click', them: 'Every key opens every bucket; limiting it means writing policies' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available (Object Lock)' },
    { label: 'Location', harbor: 'One endpoint', them: 'EU only: Germany and Finland' },
  ],
  costs: [{ gb: 100, them: '€6.49' }, { gb: 500, them: '€6.49' }, { gb: 1000, them: '€6.49' }, { gb: 2000, them: 'about €12.75' }],
  costNote: 'Hetzner: €6.49 including 1 TB, then about €6.26 per TB; 1 TB of downloads a month included.',
  chooseHarbor: [
    'You keep up to 500 GB: €2.99 a month plus VAT instead of €6.49, and under 256 MB is free. At 1 TB it is €5.97 against €6.49.',
    'You want your backups encrypted without setting anything up.',
    'You want a separate key per server without writing policies.',
  ],
  chooseThem: [
    'You want your backups stored in the EU, or next to servers you already run at Hetzner.',
    'You store several terabytes and want to grow without a review step above 1 TB.',
    'You need backups that nobody can delete for a set time (Object Lock).',
  ],
  body: (
    <>
      <p>Hetzner Object Storage is good value: €6.49 a month buys a full terabyte of storage and a terabyte of downloads, and it is one of the cheaper options per terabyte. The bigger differences are in what you get without setting anything up.</p>

      <h2>Nothing is encrypted unless you do it</h2>
      <p>Hetzner says so directly: "There is no default data-at-rest encryption of objects." You can supply your own encryption key with every upload, but Coolify and Dokploy do not, so in practice your database backups are stored as they are. On harbr.one everything is encrypted from the start, file names included.</p>

      <h2>Keys open everything</h2>
      <p>A Hetzner key opens every bucket in its project. Limiting it to one bucket, or to read only, means writing access policies. On harbr.one you create a read-only or read-and-write key per server in one click, and revoke it just as fast.</p>

      <h2>The €6.49 floor</h2>
      <p>Hetzner charges its base price as soon as a bucket exists, even an empty one, and has no free tier. Most people's backups fit comfortably in 500 GB, which is €2.99 a month plus VAT on harbr.one, and anything under 256 MB is free.</p>

      <h2>Where Hetzner is better</h2>
      <p>Hetzner can lock backups against deletion, keeps your data in its EU data centres, and grows to many terabytes without a review step. If your servers already run at Hetzner and your backup tool encrypts before uploading, it is a strong choice.</p>
      <p>A note on Hetzner Storage Box: it is cheap and popular for backups, but it does not speak S3, so Coolify and Dokploy cannot use it.</p>

      <h2>The short version</h2>
      <p>Need EU storage or a lock against deletion, and happy to handle encryption yourself? Hetzner. Want backups encrypted by default, with nothing to configure, for less? harbr.one.</p>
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
