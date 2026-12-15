import 'server-only';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import type { BucketUsage } from '@/db/schema';
import { env } from './env';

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
export const invalidate = (target: { accessKeyId?: string; tenant?: string }) => call('/invalidate', target, 10_000);
export const createBucket = (t: Tenant, name: string) => call('/buckets/create', { ...crypt(t), name });
export const deleteBucket = (t: Tenant, name: string) => call('/buckets/delete', { ...crypt(t), name }, 3_600_000);

/** Measures the tenant's storage and records it; quota decisions use this number. */
export async function refreshUsage(t: Tenant) {
  const usage = await call<{ buckets: BucketUsage[]; bytes: number }>('/usage', crypt(t), 3_600_000);
  await db().update(schema.users).set({ usedBytes: usage.bytes, buckets: usage.buckets, usageMeasuredAt: new Date(), usageDirty: false })
    .where(eq(schema.users.id, t.id));
  await invalidate({ tenant: t.tenant });
  return usage;
}
