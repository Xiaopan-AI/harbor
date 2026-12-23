import 'server-only';
import { count, eq, isNotNull } from 'drizzle-orm';
import { db, schema } from '@/db';
import { emailEnabled, waitlistConfig } from './notify';
import { listWaitlist } from './waitlist';

/** What waits for the admin: capacity requests to decide, and confirmed waitlist signups not invited yet. */
export type AdminCounts = { reviews: number; waitlist: number };

// The waitlist count costs calls to the waitlist, which can be slow or down, so a page never waits
// for it: it shows the last count (none at first) while a refresh runs in the background. A count
// is kept for 5 minutes, a failed refresh retried after 1; inviting someone clears it.
const TTL_MS = 5 * 60_000, RETRY_MS = 60_000;
let cached: { value: number; until: number } | null = null;
let refreshing: Promise<void> | null = null;
export const forgetWaitlistCount = () => { cached = null; };

async function refresh(wl: NonNullable<ReturnType<typeof waitlistConfig>>) {
  try {
    const [queue, invited] = await Promise.all([
      listWaitlist(wl),
      db().select({ email: schema.invites.email }).from(schema.invites).where(isNotNull(schema.invites.email)),
    ]);
    const known = new Set(invited.map((r) => r.email));
    cached = { value: queue.filter((w) => w.verified && !known.has(w.email)).length, until: Date.now() + TTL_MS };
  } catch (error) {
    console.error(error);
    cached = { value: cached?.value ?? 0, until: Date.now() + RETRY_MS };
  }
}

function waitlistCount(): number {
  const wl = waitlistConfig();
  if (!wl || !emailEnabled()) return 0; // nothing the admin could do about it
  if ((!cached || cached.until <= Date.now()) && !refreshing) refreshing = refresh(wl).finally(() => { refreshing = null; });
  return cached?.value ?? 0;
}

export async function adminCounts(): Promise<AdminCounts> {
  const [{ reviews }] = await db().select({ reviews: count() }).from(schema.capacityRequests).where(eq(schema.capacityRequests.status, 'pending'));
  return { reviews, waitlist: waitlistCount() };
}
