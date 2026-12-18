import { inArray, sql } from 'drizzle-orm';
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
  const used = Object.entries(body.data.keys);
  if (used.length) {
    const rows = sql.join(used.map(([id, when]) => sql`(${id}, ${new Date(when).toISOString()}::timestamptz)`), sql`, `);
    await db().execute(sql`update access_keys set last_used_at = v.t from (values ${rows}) as v(id, t) where access_keys.id = v.id`);
  }
  if (body.data.tenants.length) {
    await db().update(schema.users).set({ usageDirty: true }).where(inArray(schema.users.tenant, body.data.tenants));
  }
  await recordUploadOutcomes(body.data.stored, body.data.full); // an email that fails is retried by the scheduler
  return Response.json({});
}
