import type { MetadataRoute } from 'next';
import { ARTICLES } from '@/content/resources';
import { absolute } from '@/lib/site';

export const dynamic = 'force-dynamic'; // depends on runtime settings

export default function sitemap(): MetadataRoute.Sitemap {
  const newest = ARTICLES.reduce((latest, a) => (a.updated > latest ? a.updated : latest), '2026-12-16');
  return [
    { url: absolute('/'), changeFrequency: 'monthly', priority: 1 },
    { url: absolute('/resources'), lastModified: newest, changeFrequency: 'weekly', priority: 0.8 },
    ...ARTICLES.map((a) => ({ url: absolute(`/resources/${a.slug}`), lastModified: a.updated, changeFrequency: 'monthly' as const, priority: 0.7 })),
  ];
}
