import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { db, schema } from '@/db';
import { env } from './env';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Internal routes are for the gateway and the scheduler only: shared bearer token, compared in constant time. */
export function isInternal(request: Request): boolean {
  const bearer = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
  return timingSafeEqual(digest(bearer), digest(env().HARBOR_INTERNAL_TOKEN));
}

export const audit = (userId: string | null, action: string, detail?: Record<string, unknown>) =>
  db().insert(schema.auditLog).values({ userId, action, detail });
