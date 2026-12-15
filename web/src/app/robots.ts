import type { MetadataRoute } from 'next';
import { absolute, indexable } from '@/lib/site';

export const dynamic = 'force-dynamic'; // depends on runtime settings

export default function robots(): MetadataRoute.Robots {
  if (!indexable()) return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/dashboard', '/keys', '/billing', '/invite', '/callback'] },
    sitemap: absolute('/sitemap.xml'),
  };
}
