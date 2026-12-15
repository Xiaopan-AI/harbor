import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { isInternal } from '@/lib/internal';
import { keyState } from '@/lib/quota';

// The gateway asks this for every access key it sees (auth proxy and edge cache).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isInternal(request)) return new Response(null, { status: 401 });
  const { id } = await params;
  const [row] = await db().select().from(schema.accessKeys).innerJoin(schema.users, eq(schema.users.id, schema.accessKeys.userId))
    .where(eq(schema.accessKeys.id, id));
  if (!row) return new Response(null, { status: 404 });
  const { access_keys: key, users: owner } = row;
  return Response.json({ ...keyState(key, owner), wrappedSecret: key.wrappedSecret,
    wrappedPassword: owner.wrappedPassword, wrappedPassword2: owner.wrappedPassword2 });
}
