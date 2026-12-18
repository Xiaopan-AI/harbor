import 'server-only';
import { count, eq, isNotNull } from 'drizzle-orm';
import { db, schema } from '@/db';
import { emailEnabled, waitlistAdmin } from './notify';
import { listWaitlist } from './waitlist';

/** What waits for the admin: capacity requests to decide, and confirmed waitlist signups not invited yet. */
export type AdminCounts = { reviews: number; waitlist: number };

// The waitlist count costs a call to getwaitlist, so it is kept for a few minutes rather than
// asked on every page; inviting clears it. A failed call counts as 0 and is asked again sooner.
const TTL_MS = 5 * 60_000, RETRY_MS = 60_000;
let cached: { value: number; until: number } | null = null;
export const forgetWaitlistCount = () => { cached = null; };

async function waitlistCount(): Promise<number> {
  const wl = waitlistAdmin();
  if (!wl || !emailEnabled()) return 0; // nothing the admin could do about it
  if (cached && cached.until > Date.now()) return cached.value;
  try {
    const [queue, invited] = await Promise.all([
      listWaitlist(wl),
      db().select({ email: schema.invites.email }).from(schema.invites).where(isNotNull(schema.invites.email)),
    ]);
    const known = new Set(invited.map((r) => r.email));
    cached = { value: queue.filter((w) => w.verified && !known.has(w.email)).length, until: Date.now() + TTL_MS };
  } catch (error) {
    console.error(error);
    cached = { value: 0, until: Date.now() + RETRY_MS };
  }
  return cached.value;
}

export async function adminCounts(): Promise<AdminCounts> {
  const [[{ reviews }], waitlist] = await Promise.all([
    db().select({ reviews: count() }).from(schema.capacityRequests).where(eq(schema.capacityRequests.status, 'pending')),
    waitlistCount(),
  ]);
  return { reviews, waitlist };
}
