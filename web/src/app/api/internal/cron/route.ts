import { and, eq, isNotNull, lt, or } from 'drizzle-orm';
import { db, schema } from '@/db';
import { MEASUREMENT_LEASE_MS, purgeTrash, refreshUsage, TRASH_RETENTION_MS } from '@/lib/gateway';
import { isInternal } from '@/lib/internal';
import { retryInvites, retryStorageEmails, warnExpiringKeys } from '@/lib/notify';

export const maxDuration = 3600;

// Called on a schedule (every few minutes): purges trash deletions 30 days old, re-measures storage for tenants that wrote data, and
// for tenants whose last measurement was interrupted (its mark has outlived the lease). Then emails
// owners of access keys about to expire, and finishes storage and invite emails that failed earlier.
export async function POST(request: Request) {
  if (!isInternal(request)) return new Response(null, { status: 401 });
  const expired = await db().select().from(schema.users)
    .where(and(isNotNull(schema.users.tenant), lt(schema.users.trashOldestAt, new Date(Date.now() - TRASH_RETENTION_MS))));
  let purged = 0;
  for (const user of expired) {
    try {
      purged += (await purgeTrash({ id: user.id, tenant: user.tenant!, wrappedPassword: user.wrappedPassword!, wrappedPassword2: user.wrappedPassword2! })).purged;
      await db().update(schema.users).set({ usageDirty: true }).where(eq(schema.users.id, user.id)); // measured below
    } catch (error) { console.error('trash purge failed', user.tenant, error); }
  }
  const interrupted = lt(schema.users.usageMeasuringSince, new Date(Date.now() - MEASUREMENT_LEASE_MS));
  const dirty = await db().select().from(schema.users).where(and(or(eq(schema.users.usageDirty, true), interrupted), isNotNull(schema.users.tenant)));
  let measured = 0, failed = 0;
  for (const user of dirty) {
    try {
      if (await refreshUsage({ id: user.id, tenant: user.tenant!, wrappedPassword: user.wrappedPassword!, wrappedPassword2: user.wrappedPassword2! }, { idle: true })) measured++;
    } catch (error) { failed++; console.error('measurement failed', user.tenant, error); }
  }
  const keyEmails = await warnExpiringKeys().catch((error) => { console.error(error); return 0; });
  await retryStorageEmails().catch((error) => console.error(error));
  await retryInvites().catch((error) => console.error(error));
  return Response.json({ purged, measured, failed, keyEmails });
}
