import type { Article } from './types';
import { amazonS3 } from './amazon-s3';
import { azureBlobStorage } from './azure-blob-storage';
import { backblazeB2 } from './backblaze-b2';
import { cloudflareR2 } from './cloudflare-r2';
import { digitaloceanSpaces } from './digitalocean-spaces';
import { googleCloudStorage } from './google-cloud-storage';
import { hetznerObjectStorage } from './hetzner-object-storage';
import { idriveE2 } from './idrive-e2';
import { storj } from './storj';
import { wasabi } from './wasabi';

// One file per comparison; add new ones to this list.
export const ARTICLES: Article[] = [
  amazonS3,
  azureBlobStorage,
  backblazeB2,
  cloudflareR2,
  digitaloceanSpaces,
  googleCloudStorage,
  hetznerObjectStorage,
  idriveE2,
  storj,
  wasabi,
];

export const articleBySlug = (slug: string) => ARTICLES.find((a) => a.slug === slug);
