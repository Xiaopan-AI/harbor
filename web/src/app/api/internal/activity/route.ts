import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '@/db';
import { isInternal } from '@/lib/internal';
import { recordUploadOutcomes } from '@/lib/notify';

// stored: tenants with an upload that worked; full: tenants whose latest upload was refused for lack of space.
const Body = z.object({ keys: z.record(z.string(), z.iso.datetime()), tenants: z.array(z.string()),
  stored: z.array(z.string()).default([]), full: z.array(z.string()).default([]) });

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
  // An email that could not be sent: the gateway keeps the batch and sends it again. Repeating the
  // rest is harmless, and an email already sent is not sent twice.
  const unsent = await recordUploadOutcomes(body.data.stored, body.data.full);
  return unsent ? Response.json({ unsent }, { status: 503 }) : Response.json({});
}
