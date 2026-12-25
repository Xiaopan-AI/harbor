import 'server-only';
import { and, eq, isNull, lt, or } from 'drizzle-orm';
import { db, schema } from '@/db';
import type { BucketUsage } from '@/db/schema';
import { env } from './env';
import { checkUsageWarning } from './notify';

type Tenant = { id: string; tenant: string; wrappedPassword: string; wrappedPassword2: string };

async function call<T>(path: string, body: unknown, timeoutMs = 120_000): Promise<T> {
  const response = await fetch(`${env().HARBOR_GATEWAY_ADMIN_URL}${path}`, { method: 'POST', body: JSON.stringify(body),
    headers: { authorization: `Bearer ${env().HARBOR_INTERNAL_TOKEN}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' });
  if (!response.ok) throw new Error(`gateway ${path} failed (${response.status})`);
  return response.json() as Promise<T>;
}
const crypt = (t: Tenant) => ({ tenant: t.tenant, wrappedPassword: t.wrappedPassword, wrappedPassword2: t.wrappedPassword2 });

/** Makes the gateway forget cached key state so a change applies to the next request. */
export const invalidate = (target: { accessKeyId?: string; tenant?: string; measuredThrough?: string }) => call('/invalidate', target, 10_000);
export const createBucket = (t: Tenant, name: string) => call('/buckets/create', { ...crypt(t), name });
export const deleteBucket = (t: Tenant, name: string) => call('/buckets/delete', { ...crypt(t), name }, 3_600_000);
export type FolderEntry = { name: string; dir: boolean; size: number; modified: string };
/** One folder of a bucket ('' for its top), folders first, sized by their contents and dated by their newest file; `total` counts entries past the gateway's cap too. */
export const listFolder = (t: Tenant, name: string, path: string) =>
  call<{ entries: FolderEntry[]; total: number }>('/buckets/list', { ...crypt(t), name, path });

/** A measurement still marked as running after this long was interrupted and is run again. */
export const MEASUREMENT_LEASE_MS = 3_600_000 + 10 * 60_000; // the gateway call's timeout plus slack

/** Measures the tenant's storage and records it; quota decisions use this number. */
// `idle`: the scheduler's runs can overlap, so it measures an account only if no other measurement
// holds it (no mark, or one older than the lease); returns undefined when skipped.
export async function refreshUsage(t: Tenant, { idle = false } = {}) {
  // Clear the dirty flag before measuring: a write reported during or after the measurement sets
  // it again and is picked up by the next run, instead of being wiped out by this one. The
  // "measuring since" mark is stored with it, so a run cut short by a restart is not lost: the
  // scheduler picks up marks older than the lease.
  const mine = eq(schema.users.id, t.id);
  const startedAt = new Date();
  const finished = () => db().update(schema.users).set({ usageMeasuringSince: null })
    .where(and(mine, eq(schema.users.usageMeasuringSince, startedAt))); // only this run's own mark
  const free = or(isNull(schema.users.usageMeasuringSince), lt(schema.users.usageMeasuringSince, new Date(startedAt.getTime() - MEASUREMENT_LEASE_MS)));
  const claimed = await db().update(schema.users).set({ usageDirty: false, usageMeasuringSince: startedAt })
    .where(idle ? and(mine, free) : mine).returning({ id: schema.users.id });
  if (!claimed.length) return;
  let usage: { buckets: BucketUsage[]; bytes: number; measuredThrough: string };
  try { usage = await call('/usage', crypt(t), 3_600_000); } catch (error) {
    await db().update(schema.users).set({ usageDirty: true }).where(mine);
    await finished();
    throw error;
  }
  // Measurements can overlap (a bucket action and the scheduler): only a newer one is stored.
  const stored = await db().update(schema.users).set({ usedBytes: usage.bytes, buckets: usage.buckets, usageMeasuredAt: startedAt })
    .where(and(mine, or(isNull(schema.users.usageMeasuredAt), lt(schema.users.usageMeasuredAt, startedAt)))).returning({ id: schema.users.id });
  // The gateway keeps counting uploads charged after this measurement began.
  if (!stored.length) { await finished(); return; }
  try { await invalidate({ tenant: t.tenant, measuredThrough: usage.measuredThrough }); } catch (error) {
    // Until the gateway hears about this measurement it counts those uploads twice. Mark the
    // tenant for another run; acknowledging is idempotent, so repeating it is safe.
    await db().update(schema.users).set({ usageDirty: true }).where(mine);
    await finished();
    throw error;
  }
  await finished();
  // An email that cannot be sent must not fail the measurement; the next one tries again.
  await checkUsageWarning(t.id).catch((error) => console.error(error));
  return usage;
}
