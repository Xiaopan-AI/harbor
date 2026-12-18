import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { getLogtoContext } from '@logto/next/server-actions';
import { db, schema } from '@/db';
import { env } from './env';

export const logtoConfig = () => {
  const e = env();
  return { endpoint: e.LOGTO_ENDPOINT, appId: e.LOGTO_APP_ID, appSecret: e.LOGTO_APP_SECRET, baseUrl: e.APP_URL,
    cookieSecret: e.LOGTO_COOKIE_SECRET, cookieSecure: e.APP_URL.startsWith('https://'), scopes: ['email'] };
};

export type User = typeof schema.users.$inferSelect;

/** The signed-in user's row, created on first sight; null when signed out. Once per request. */
export const currentUser = cache(async (): Promise<User | null> => {
  const context = await getLogtoContext(logtoConfig());
  const sub = context.isAuthenticated ? context.claims?.sub : undefined;
  if (!sub) return null;
  const email = context.claims?.email ?? null;
  const [user] = await db().insert(schema.users).values({ logtoSub: sub, email })
    .onConflictDoUpdate({ target: schema.users.logtoSub, set: { email } }).returning();
  return user;
});

export async function requireUser(): Promise<User> {
  return (await currentUser()) ?? redirect('/');
}

/** A user who has redeemed an invite and therefore has storage. */
export async function requireTenant(): Promise<User & { tenant: string; wrappedPassword: string; wrappedPassword2: string }> {
  const user = await requireUser();
  if (!user.tenant || !user.wrappedPassword || !user.wrappedPassword2) redirect('/invite');
  return user as User & { tenant: string; wrappedPassword: string; wrappedPassword2: string };
}

/** True for the account named by SUPERADMIN_ACCOUNT, and only once Logto has verified its email. */
export async function isSuperAdmin(): Promise<boolean> {
  const admin = env().SUPERADMIN_ACCOUNT?.toLowerCase();
  if (!admin) return false;
  const context = await getLogtoContext(logtoConfig());
  const claims = context.isAuthenticated ? context.claims : undefined;
  return claims?.email_verified === true && claims.email?.toLowerCase() === admin;
}

/** The admin panel and every admin action call this; anyone else gets a plain 404. */
export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (!(await isSuperAdmin())) notFound();
  return user;
}
