import type { Article } from './types';
import { HARBOR, harborPrice } from './harbor';

export const azureBlobStorage: Article = {
  slug: 'harbr-one-vs-azure-blob-storage',
  competitor: 'Azure Blob Storage',
  title: 'harbr.one vs Azure Blob Storage for S3 backups',
  description: 'Azure Blob Storage has no S3 API, so Coolify, Dokploy and other S3 backup tools cannot write to it without a gateway. Here is how the two compare.',
  published: '2026-12-16',
  updated: '2026-12-16',
  checked: '2026-12-16',
  rows: [
    { label: 'S3 API', harbor: 'Yes, native', them: 'No. S3-only tools need a third-party gateway' },
    { label: 'Pricing', harbor: harborPrice(), them: '$0.0208 per GB-month (Hot, LRS, East US), plus operations and downloads' },
    { label: 'Free to start', harbor: HARBOR.free, them: '$200 credit for 30 days; card and phone number required' },
    { label: 'Downloads (restores)', harbor: 'No download fees', them: 'First 100 GB a month free, then $0.087 per GB' },
    { label: 'Spending cap', harbor: 'Built in: uploads past your storage are refused, never billed', them: 'Only on free and credit-based subscriptions, not pay-as-you-go' },
    { label: 'Credentials', harbor: 'Access key pairs, one per server, read-only or expiring', them: 'Account keys with full access, or SAS tokens and Entra ID roles' },
    { label: 'Encryption at rest', harbor: 'Always on, keys unique to your account', them: 'Always on (AES-256); customer-managed keys available' },
    { label: 'Immutability', harbor: 'Not available', them: 'Versioning and WORM retention policies' },
    { label: 'Redundancy (cheapest tier)', harbor: HARBOR.durability, them: 'LRS: three copies in one datacentre' },
  ],
  costs: [{ gb: 100, them: '$2.08' }, { gb: 500, them: '$10.40' }, { gb: 1000, them: '$20.80' }, { gb: 2000, them: '$41.60' }],
  costNote: 'Azure: Hot LRS in East US, before operations and downloads; restoring 1 TB adds about $78.',
  chooseHarbor: [
    'Your backup tool writes to S3: Coolify, Dokploy, most backup plugins, aws-cli scripts.',
    'You want an access key and secret per server, not account keys or SAS tokens.',
    'You want a fixed bill with free restores.',
    'You store hundreds of gigabytes: 500 GB is €2.99 a month plus VAT, against $10.40 in Hot storage before downloads.',
  ],
  chooseThem: [
    'You store well under 150 GB and rarely restore: per-GB storage then costs less than harbr.one\'s €2.99 starting plan.',
    'Your company runs on Microsoft 365 and Azure and needs Entra ID access control and Azure compliance.',
    'Your tools speak the Azure Blob API natively.',
    'You need immutable (WORM) retention or geo-redundant storage.',
  ],
  body: (
    <>
      <p>This comparison is short because of one fact: Azure Blob Storage does not speak S3. Microsoft documents no S3-compatible endpoint, and its own Q&amp;A pages point people who need one to third-party gateways. Coolify's list of supported S3 providers does not include Azure, and Dokploy's backup destinations are all S3.</p>

      <h2>No S3 means another moving part</h2>
      <p>To send Coolify or Dokploy backups to Azure you would run an S3-to-Azure gateway yourself, such as the open-source s3proxy, keep it patched, and trust it with your credentials. That is a second service to operate for the sake of a backup target. harbr.one is an S3 endpoint: you paste the endpoint, access key and secret into the backup settings and you are done.</p>

      <h2>Credentials built for a different world</h2>
      <p>An Azure storage account key grants full access to everything in the account, and Microsoft recommends disabling it in favour of Entra ID roles or SAS tokens. Those are good tools inside an Azure organisation, but none of them is the access-key-and-secret pair a self-hosted backup tool expects. On harbr.one each server gets its own key, read only or read and write, optionally expiring, and revocable in one click.</p>

      <h2>Cost when you restore</h2>
      <p>Hot LRS storage in East US is about $0.0208 per GB-month, so storing backups is cheap. Restoring them is not: after 100 GB a month free, downloads cost $0.087 per GB, about $78 for a 1 TB restore and roughly $100 for that month in total. Cool and Cold tiers lower storage costs but add retrieval fees, and the Cold tier bills each nightly dump for 90 days. A spending limit exists only on free and credit-based subscriptions, not pay-as-you-go.</p>
      <p className="note">On harbr.one you pay for storage only. Restores add nothing.</p>

      <h2>Where Azure is better</h2>
      <p>Azure has blob versioning, immutable WORM policies that cannot be shortened once locked, customer-managed keys, and zone or geo-redundant storage options. The cheapest LRS tier keeps three copies in a single datacentre; harbr.one keeps a single copy at its storage provider. For regulated workloads already inside Azure, Blob Storage is the natural choice.</p>

      <h2>The short version</h2>
      <p>If your tools speak S3, Azure Blob Storage needs a gateway before it can even be compared. harbr.one is the S3 endpoint itself, with per-server keys, free restores and a bill that cannot run away.</p>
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
