import { z } from 'zod';

const schema = z.object({
  APP_URL: z.url(),
  S3_ENDPOINT: z.url(),
  DATABASE_URL: z.string().min(1),
  LOGTO_ENDPOINT: z.url(),
  LOGTO_APP_ID: z.string().min(1),
  LOGTO_APP_SECRET: z.string().min(1),
  LOGTO_COOKIE_SECRET: z.string().min(32),
  HARBOR_INTERNAL_TOKEN: z.string().min(32),
  HARBOR_GATEWAY_ADMIN_URL: z.url(),
  HARBOR_GATEWAY_PUBLIC_KEY: z.string().min(1),
  // Search engines may index the site only when this is "true" (production). Anything else,
  // including unset, sends noindex everywhere, so staging copies stay out of search results.
  PUBLIC_INDEXING: z.enum(['true', 'false']).optional(),
  // Google Tag Manager container, loaded on every page when set (production only).
  GTM_ID: z.string().regex(/^GTM-[A-Z0-9]{4,12}$/).optional(),
});

let parsed: z.infer<typeof schema> | undefined;
/** Read at request time, not at build time, so the image holds no configuration. */
export function env() {
  if (!parsed) {
    const result = schema.safeParse(process.env);
    if (!result.success) throw new Error(`Missing or invalid settings: ${result.error.issues.map((i) => i.path.join('.')).join(', ')}`);
    parsed = result.data;
  }
  return parsed;
}
