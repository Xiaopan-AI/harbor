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
  // Billing. Without STRIPE_SECRET_KEY paid storage is not on sale; the other three are then ignored.
  STRIPE_SECRET_KEY: z.string().regex(/^(sk|rk)_/).optional(), // secret or restricted key
  STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),
  STRIPE_PRICE_ID: z.string().startsWith('price_').optional(),
  STRIPE_PORTAL_CONFIGURATION: z.string().startsWith('bpc_').optional(),
  // The waitlist's project (a LaunchList `prj_…` ID). With WAITLIST_API_KEY, the landing page shows
  // the waitlist form and the admin page lists it; unset or empty hides both.
  WAITLIST_ID: z.string().trim().regex(/^(prj_[A-Za-z0-9]+)?$/).transform((s) => s || undefined).optional(),
  // A LaunchList API key with the contacts read, write and delete scopes: signs people up, lists the
  // waitlist on the admin page and takes invited people off it.
  WAITLIST_API_KEY: z.string().trim().min(1).optional(),
  // Email through resend.com. Without RESEND_API_KEY no email is sent; EMAIL_FROM is then ignored.
  RESEND_API_KEY: z.string().startsWith('re_').optional(),
  EMAIL_FROM: z.string().min(3).optional(), // e.g. harbr.one <noreply@harbr.one>, on a domain verified in Resend
  // The signed-in account with this verified email address sees the admin panel.
  SUPERADMIN_ACCOUNT: z.email().optional(),
}).refine((e) => !e.STRIPE_SECRET_KEY || (e.STRIPE_WEBHOOK_SECRET && e.STRIPE_PRICE_ID), {
  message: 'STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_ID are required with STRIPE_SECRET_KEY', path: ['STRIPE_SECRET_KEY'],
}).refine((e) => !e.RESEND_API_KEY || e.EMAIL_FROM, {
  message: 'EMAIL_FROM is required with RESEND_API_KEY', path: ['EMAIL_FROM'],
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
