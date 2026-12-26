'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { isIP } from 'node:net';
import { and, count, eq, isNull } from 'drizzle-orm';
import { signIn, signOut } from '@logto/next/server-actions';
import { z } from 'zod';
import { db, schema } from '@/db';
import { createBucket, deleteBucket, deleteFromTrash, invalidate, listFolder, listTrash, refreshUsage, restoreFromTrash, type FolderEntry } from '@/lib/gateway';
import { isBucketName, newAccessKeyId, newCryptPassword, newSecretAccessKey, newTenantId } from '@/lib/ids';
import { audit } from '@/lib/internal';
import { normalizeInviteCode } from '@/lib/invite-code';
import { MAX_KEYS_PER_USER } from '@/lib/quota';
import { logtoConfig, requireTenant, requireUser } from '@/lib/session';
import { checkUsageWarning, notifyKeyCreated, waitlistConfig } from '@/lib/notify';
import { siteUrl } from '@/lib/site';
import { WARN_PERCENTS } from '@/lib/storage-emails';
import { joinWaitlist, refId, type WaitlistSignup } from '@/lib/waitlist';
import { wrap } from '@/lib/wrap';

export type FormState = { error?: string; created?: { id: string; secret: string; label: string } };

export async function signInAction() { await signIn(logtoConfig()); }
export async function signOutAction() { await signOut(logtoConfig()); }

export async function redeemInvite(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  if (user.tenant) redirect('/dashboard');
  const code = normalizeInviteCode(String(form.get('code') ?? ''));
  const redeemed = await db().transaction(async (tx) => {
    // Lock the user first, so two redemptions by the same user run one after the other and the
    // second sees the storage the first one set up instead of replacing it.
    const [current] = await tx.select({ tenant: schema.users.tenant }).from(schema.users).where(eq(schema.users.id, user.id)).for('update');
    if (!current || current.tenant) return 'already' as const;
    // The update succeeds for exactly one caller, so a code cannot be used twice.
    const [invite] = await tx.update(schema.invites).set({ redeemedBy: user.id, redeemedAt: new Date() })
      .where(and(eq(schema.invites.code, code), isNull(schema.invites.redeemedBy))).returning();
    if (!invite) return false;
    await tx.update(schema.users).set({ tenant: newTenantId(), wrappedPassword: wrap(newCryptPassword()), wrappedPassword2: wrap(newCryptPassword()) })
      .where(eq(schema.users.id, user.id));
    return true;
  });
  if (redeemed === 'already') redirect('/dashboard');
  if (!redeemed) return { error: 'That code is not valid or has already been used.' };
  await audit(user.id, 'invite.redeem');
  redirect('/dashboard');
}

const NewKey = z.object({
  label: z.string().trim().min(1, 'Give the key a label.').max(60),
  access: z.enum(['write', 'append', 'read']),
  expiresInDays: z.union([z.literal(0), z.literal(30), z.literal(90), z.literal(365)]),
});

export async function createKey(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireTenant();
  const input = NewKey.safeParse({ label: form.get('label'), access: form.get('access'), expiresInDays: Number(form.get('expires') ?? 0) });
  if (!input.success) return { error: input.error.issues[0].message };
  const [{ n }] = await db().select({ n: count() }).from(schema.accessKeys)
    .where(and(eq(schema.accessKeys.userId, user.id), isNull(schema.accessKeys.revokedAt)));
  if (n >= MAX_KEYS_PER_USER) return { error: `You can have at most ${MAX_KEYS_PER_USER} active keys. Revoke one first.` };
  const id = newAccessKeyId(), secret = newSecretAccessKey();
  const { label, access, expiresInDays } = input.data;
  await db().insert(schema.accessKeys).values({ id, userId: user.id, label, access, readOnly: access === 'read', wrappedSecret: wrap(secret),
    expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 86_400_000) : null });
  await audit(user.id, 'key.create', { id, access, expiresInDays });
  // Tells the owner, so a key someone else made in their name does not go unnoticed. Never blocks creation.
  await notifyKeyCreated(user, { id, label, access }).catch((error) => console.error(`key-created email failed: ${error.message}`));
  revalidatePath('/keys');
  return { created: { id, secret, label } }; // the only time the secret leaves the server
}

export async function revokeKey(form: FormData) {
  const user = await requireTenant();
  const id = String(form.get('id') ?? '');
  const [key] = await db().update(schema.accessKeys).set({ revokedAt: new Date() })
    .where(and(eq(schema.accessKeys.id, id), eq(schema.accessKeys.userId, user.id), isNull(schema.accessKeys.revokedAt))).returning();
  if (key) {
    // Takes effect on the next request; if the gateway is away, its cache expires within a minute.
    await invalidate({ accessKeyId: id }).catch((error) => console.error(error));
    await audit(user.id, 'key.revoke', { id });
  }
  revalidatePath('/keys');
}

export async function createBucketAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireTenant();
  const name = String(form.get('name') ?? '').trim();
  if (!isBucketName(name)) return { error: 'Use 3 to 63 lowercase letters, digits and hyphens, starting and ending with a letter or digit.' };
  if (user.buckets.some((b) => b.name === name)) return { error: 'You already have a bucket with that name.' };
  try {
    await createBucket(user, name);
  } catch { return { error: 'The bucket could not be created. Try again in a minute.' }; }
  await refreshUsage(user).catch((error) => console.error(error)); // a failed measurement is retried by the scheduler
  await audit(user.id, 'bucket.create', { name });
  revalidatePath('/dashboard');
  return {};
}

export async function deleteBucketAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireTenant();
  const name = String(form.get('name') ?? '');
  if (!user.buckets.some((b) => b.name === name)) return { error: 'That bucket does not exist.' };
  if (form.get('confirm') !== name) return { error: 'Type the bucket name exactly to confirm.' };
  try {
    await deleteBucket(user, name);
  } catch { return { error: 'The bucket could not be deleted. Try again in a minute.' }; }
  await refreshUsage(user).catch((error) => console.error(error)); // a failed measurement is retried by the scheduler
  await audit(user.id, 'bucket.delete', { name });
  revalidatePath('/dashboard');
  return {};
}

export type FolderListing = { entries: FolderEntry[]; total: number } | { error: string };

/** The dashboard's bucket explorer: one folder of one of the user's buckets. */
export async function listFolderAction(bucket: string, path: string): Promise<FolderListing> {
  const user = await requireTenant();
  if (!user.buckets.some((b) => b.name === bucket)) return { error: 'That bucket does not exist.' };
  try {
    return await listFolder(user, bucket, path);
  } catch { return { error: 'This folder could not be opened. Try again in a minute.' }; }
}

/** The dashboard's trash: one folder of it ('' for its deletions). */
export async function listTrashAction(path: string): Promise<FolderListing> {
  const user = await requireTenant();
  try {
    return await listTrash(user, path);
  } catch { return { error: 'The trash could not be opened. Try again in a minute.' }; }
}

export type TrashResult = { error?: string; left?: number };

/** Moves a trashed file or folder back where it was deleted from. The gateway checks the path. */
export async function restoreAction(path: string, dir: boolean): Promise<TrashResult> {
  const user = await requireTenant();
  let left: number;
  try {
    ({ left } = await restoreFromTrash(user, path, dir));
  } catch { return { error: 'This could not be restored. Try again in a minute.' }; }
  await refreshUsage(user).catch((error) => console.error(error)); // the scheduler retries a failed measurement
  await audit(user.id, 'trash.restore', { path, dir, left });
  revalidatePath('/dashboard');
  return { left };
}

/** Deletes a trashed file or folder for good; no path empties the trash. Only the dashboard can. */
export async function deleteForeverAction(path: string | null, dir: boolean): Promise<TrashResult> {
  const user = await requireTenant();
  try {
    await deleteFromTrash(user, path, dir);
  } catch { return { error: 'This could not be deleted. Try again in a minute.' }; }
  await refreshUsage(user).catch((error) => console.error(error));
  await audit(user.id, path ? 'trash.delete' : 'trash.empty', path ? { path, dir } : {});
  revalidatePath('/dashboard');
  return {};
}

export type WaitlistState = { error?: string; email?: string; joined?: WaitlistSignup };

/** The landing page's waitlist form. The waitlist's ID and key stay here, so the form is the only way in. */
export async function joinWaitlistAction(_: WaitlistState, form: FormData): Promise<WaitlistState> {
  const wl = waitlistConfig();
  if (!wl) return { error: 'The waitlist is closed.' };
  const typed = String(form.get('email') ?? '').trim();
  const email = z.email().safeParse(typed);
  if (!email.success) return { error: 'Enter a valid email address.', email: typed };
  // A field people never see: only bots fill it in. They are told they joined, so they do not retry.
  if (String(form.get('hp_field') ?? '')) return { joined: { email: email.data, verified: false, place: null, referralLink: null } };
  try {
    // The visitor's address as the proxy in front of the app saw it; sent only when it is one, or the waitlist refuses the call.
    const h = await headers();
    const ip = (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? '').trim();
    return { joined: await joinWaitlist({ ...wl, email: email.data, ref: refId(String(form.get('ref') ?? '')), ip: isIP(ip) ? ip : undefined, siteUrl: siteUrl() }) };
  } catch (e) {
    console.error(e);
    return { error: 'You could not be added just now. Try again in a minute.', email: email.data };
  }
}

/** The storage warning threshold from the Storage page: a percentage, or "off". */
export async function setUsageWarning(form: FormData) {
  const user = await requireTenant();
  const value = String(form.get('percent') ?? '');
  const percent = value === 'off' ? null : Number(value);
  if (percent !== null && !(WARN_PERCENTS as readonly number[]).includes(percent)) return;
  await db().update(schema.users).set({ usageWarnPercent: percent }).where(eq(schema.users.id, user.id));
  await audit(user.id, 'settings.usage_warning', { percent });
  // Already past a lower threshold: the warning goes out now, not at the next upload.
  await checkUsageWarning(user.id).catch((error) => console.error(error));
  revalidatePath('/dashboard');
}
