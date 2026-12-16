import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const azureBlobStorage: Article = {
  slug: 'harbr-one-vs-azure-blob-storage',
  competitor: 'Azure Blob Storage',
  title: 'harbr.one vs Azure Blob Storage for S3 backups',
  description: 'Azure Blob Storage does not speak S3, so Coolify, Dokploy and other S3 backup tools cannot use it without extra software. How harbr.one compares.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'Works with S3 backup tools', harbor: 'Yes, it is S3', them: 'No; needs a gateway you run yourself' },
    { label: 'Price', harbor: harborPrice(), them: '$0.0208 per GB a month, plus operations and downloads' },
    { label: 'Free to start', harbor: HARBOR.free, them: '$200 credit for 30 days; card and phone number required' },
    { label: 'Restoring your backups', harbor: 'Free', them: 'First 100 GB a month free, then $0.087 per GB' },
    { label: 'Spending cap', harbor: 'Built in: when your space is full, uploads stop and the bill stays the same', them: 'Only on free and credit-based subscriptions' },
    { label: 'A key for each server', harbor: 'One click', them: 'Account keys with full access, or Azure\'s own token types' },
    { label: 'Undeletable backups', harbor: 'Not offered', them: 'Available' },
    { label: 'Copies kept', harbor: HARBOR.durability, them: 'Three copies in one data centre (cheapest tier)' },
  ],
  costs: [{ gb: 100, them: '$2.08' }, { gb: 500, them: '$10.40' }, { gb: 1000, them: '$20.80' }, { gb: 2000, them: '$41.60' }],
  costNote: 'Azure: Hot LRS in East US, before operations and downloads; restoring 1 TB adds about $78.',
  chooseHarbor: [
    'Your backups come from Coolify, Dokploy or another tool that speaks S3.',
    'You want a simple key per server.',
    'You want a fixed bill with free restores.',
    'You keep a few hundred gigabytes: 500 GB is €2.99 a month plus VAT, against $10.40 on Azure before downloads.',
  ],
  chooseThem: [
    'Your tools speak Azure\'s own storage language, you store well under 150 GB and you rarely restore.',
    'Your company already runs on Microsoft 365 and Azure.',
    'You need backups that nobody can delete for a set time, or copies in several regions.',
  ],
  body: (
    <>
      <p>This one is short. Azure Blob Storage does not speak S3, the language Coolify, Dokploy and most backup tools use. To use it you would run a translation service yourself, keep it updated and trust it with your keys: a second thing to look after, just for backups.</p>
      <p>harbr.one is S3. Paste the address and a key into your backup settings and you are done.</p>

      <h2>What a restore costs</h2>
      <p>Storing on Azure is cheap. Getting it back is not: after 100 GB a month, downloads cost $0.087 per GB, about $78 more for a 1 TB restore. Spending limits only exist on free and credit-based subscriptions.</p>
      <p className="note">On harbr.one you pay for space only. Restores are free.</p>

      <h2>Where Azure is better</h2>
      <p>Azure can lock backups so they cannot be deleted, keep copies in several places, and fits naturally if your company already runs on Microsoft. harbr.one keeps one copy and has no lock.</p>

      <h2>The short version</h2>
      <p>If your tools speak S3, Azure needs extra software before it even works. harbr.one works out of the box, with free restores and a fixed price.</p>
    </>
  ),
  sources: [
    { label: 'Azure Blob Storage pricing', url: 'https://azure.microsoft.com/en-us/pricing/details/storage/blobs/' },
    { label: 'Azure Retail Prices API (Block Blob, East US)', url: "https://prices.azure.com/api/retail/prices?$filter=serviceName%20eq%20'Storage'%20and%20armRegionName%20eq%20'eastus'%20and%20productName%20eq%20'General%20Block%20Blob%20v2'" },
    { label: 'Azure bandwidth pricing', url: 'https://azure.microsoft.com/en-us/pricing/details/bandwidth/' },
    { label: 'Azure free account', url: 'https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account' },
    { label: 'Microsoft Q&A: S3 API support over Azure Blob Storage', url: 'https://learn.microsoft.com/en-us/answers/questions/1183760/s3-api-support-over-azure-blob-storage' },
    { label: 'Authorizing access to data in Azure Storage', url: 'https://learn.microsoft.com/en-us/azure/storage/common/authorize-data-access' },
    { label: 'Access tiers and early deletion', url: 'https://learn.microsoft.com/en-us/azure/storage/blobs/access-tiers-overview' },
    { label: 'Azure Storage encryption', url: 'https://learn.microsoft.com/en-us/azure/storage/common/storage-service-encryption' },
    { label: 'Immutable storage for blobs', url: 'https://learn.microsoft.com/en-us/azure/storage/blobs/immutable-storage-overview' },
    { label: 'Azure Storage redundancy', url: 'https://learn.microsoft.com/en-us/azure/storage/common/storage-redundancy' },
    { label: 'Azure spending limit', url: 'https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit' },
    { label: 'Coolify: S3 storage providers', url: 'https://coolify.io/docs/knowledge-base/s3/introduction' },
  ],
};
