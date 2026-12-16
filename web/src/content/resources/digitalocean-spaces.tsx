import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const digitaloceanSpaces: Article = {
  slug: 'harbr-one-vs-digitalocean-spaces',
  competitor: 'DigitalOcean Spaces',
  title: 'harbr.one vs DigitalOcean Spaces for database backups',
  description: 'DigitalOcean Spaces is simple and fairly priced at $5 for 250 GiB. How harbr.one compares on price, a free start and encryption that is always on.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Price', harbor: harborPrice(), them: '$5 a month including 250 GiB, then $0.02 per GiB' },
    { label: 'Free to start', harbor: HARBOR.free, them: '$5 credit for 90 days; card required' },
    { label: 'Minimum charge', harbor: 'None', them: '$5 a month while any bucket exists' },
    { label: 'Restoring your backups', harbor: 'Free', them: '1,024 GiB a month included, then $0.01 per GiB' },
    { label: 'A key for each server', harbor: 'One click, with an optional expiry date', them: 'Per bucket; expiry not documented' },
    { label: 'Encryption', harbor: 'Always on, file names included', them: 'Encrypted at rest' },
    { label: 'Regions', harbor: 'One', them: '13' },
  ],
  costs: [{ gb: 100, them: '$5.00' }, { gb: 500, them: '$9.31' }, { gb: 1000, them: '$18.63' }, { gb: 2000, them: '$37.25' }],
  costNote: 'DigitalOcean: $5 including 250 GiB, then $0.02 per GiB; 1,024 GiB of downloads a month included.',
  chooseHarbor: [
    'You want to start free, without a card, and pay only when you outgrow 256 MB.',
    'You keep more than 250 GiB: 500 GB is €2.99 and 1 TB €5.97 a month plus VAT, against $9.31 and $18.63.',
    'You want keys that expire on their own, for temporary servers.',
  ],
  chooseThem: [
    'Your servers run on DigitalOcean, where traffic to Spaces is fast and free.',
    'You want to pick a region close to your servers.',
    'You also serve public files and want a built-in CDN.',
  ],
  body: (
    <>
      <p>DigitalOcean Spaces is one of the friendlier storage services: one price, no request fees and a control panel that makes sense. It is a fair benchmark. Here is where harbr.one differs.</p>

      <h2>Price</h2>
      <p>Spaces costs $5 a month for 250 GiB, billed while any bucket exists, and DigitalOcean does not refund. Beyond that it is $0.02 per GiB, so 1 TB comes to about $18.63 a month. harbr.one starts free with 256 MB and no card, so you can try a backup and a restore before paying anything. After that, 500 GB is €2.99 a month plus VAT, which is plenty for most people.</p>

      <h2>Keys and encryption</h2>
      <p>Both encrypt your data; harbr.one also encrypts file names, with nothing to set up. Spaces keys can be limited to one bucket, which harbr.one keys cannot. harbr.one keys can expire on a date you choose, which suits temporary servers.</p>

      <h2>Where Spaces is better</h2>
      <p>If your servers run on DigitalOcean, keeping backups next to them is fast and free, you can pick from 13 regions, and Spaces can also serve public files through a CDN. harbr.one keeps one copy and cannot lock backups against deletion, so keep a second copy of anything irreplaceable.</p>

      <h2>The short version</h2>
      <p>On DigitalOcean already? Spaces makes sense. Servers anywhere else, and want a free start, a lower price at 500 GB and encryption that is always on? Try harbr.one.</p>
    </>
  ),
  sources: [
    { label: 'Spaces pricing (docs)', url: 'https://docs.digitalocean.com/products/spaces/details/pricing/' },
    { label: 'Spaces pricing and FAQ', url: 'https://www.digitalocean.com/pricing/spaces-object-storage' },
    { label: 'Spaces limits', url: 'https://docs.digitalocean.com/products/spaces/details/limits/' },
    { label: 'Spaces S3 compatibility', url: 'https://docs.digitalocean.com/products/spaces/reference/s3-compatibility/' },
    { label: 'Managing Spaces access keys', url: 'https://docs.digitalocean.com/products/spaces/how-to/manage-access/' },
    { label: 'Spaces shared responsibility model', url: 'https://www.digitalocean.com/security/shared-responsibility-model-spaces' },
    { label: 'Spaces regional availability', url: 'https://docs.digitalocean.com/products/spaces/details/availability/' },
    { label: 'DigitalOcean payment methods', url: 'https://docs.digitalocean.com/support/payment-methods/' },
  ],
};
