import { and, eq, isNotNull } from 'drizzle-orm';
import { db, schema } from '@/db';
import { refreshUsage } from '@/lib/gateway';
import { isInternal } from '@/lib/internal';

export const maxDuration = 3600;

// Called on a schedule (every few minutes): re-measures storage for tenants that wrote data.
export async function POST(request: Request) {
  if (!isInternal(request)) return new Response(null, { status: 401 });
  const dirty = await db().select().from(schema.users).where(and(eq(schema.users.usageDirty, true), isNotNull(schema.users.tenant)));
  let measured = 0, failed = 0;
  for (const user of dirty) {
    try {
      await refreshUsage({ id: user.id, tenant: user.tenant!, wrappedPassword: user.wrappedPassword!, wrappedPassword2: user.wrappedPassword2! });
      measured++;
    } catch { failed++; }
  }
  return Response.json({ measured, failed });
}
