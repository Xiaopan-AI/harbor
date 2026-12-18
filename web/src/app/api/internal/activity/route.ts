import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '@/db';
import { isInternal } from '@/lib/internal';
import { recordUploadOutcomes } from '@/lib/notify';

// quota: each tenant's latest upload outcome, "full" (refused for lack of space) or "stored".
const Body = z.object({ keys: z.record(z.string(), z.iso.datetime()), tenants: z.array(z.string()),
  quota: z.record(z.string(), z.enum(['full', 'stored'])).optional() });

// The gateway reports which keys were used and which tenants wrote data.
export async function POST(request: Request) {
  if (!isInternal(request)) return new Response(null, { status: 401 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return new Response(null, { status: 400 });
  for (const [id, when] of Object.entries(body.data.keys)) {
    await db().update(schema.accessKeys).set({ lastUsedAt: new Date(when) }).where(eq(schema.accessKeys.id, id));
  }
  if (body.data.tenants.length) {
    await db().update(schema.users).set({ usageDirty: true }).where(inArray(schema.users.tenant, body.data.tenants));
  }
  if (body.data.quota) await recordUploadOutcomes(body.data.quota);
  return Response.json({});
}
