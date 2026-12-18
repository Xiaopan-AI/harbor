import 'server-only';
import { and, eq, gt, inArray, isNotNull, isNull, lte, or, lt } from 'drizzle-orm';
import { db, schema } from '@/db';
import { sendEmail, type Email } from './email';
import { env } from './env';
import { quotaBytes } from './quota';
import { siteUrl } from './site';
import { EMAIL_KINDS, EXPIRY_NOTICE_MS, FULL_EMAIL_GAP_MS, renderEmail, usageWarningStep, type EmailCopy, type EmailFacts, type EmailKind } from './storage-emails';

/** Email is sent only when RESEND_API_KEY is set; without it every notice below is skipped, not queued. */
export const emailEnabled = () => !!env().RESEND_API_KEY;
const send = (email: Email, key: string) => sendEmail({ apiKey: env().RESEND_API_KEY!, from: env().EMAIL_FROM! }, email, key);

/** An email's wording: the admin's edit if there is one, else the default in code. */
export async function emailCopy(kind: EmailKind): Promise<EmailCopy> {
  const [row] = await db().select().from(schema.emailTemplates).where(eq(schema.emailTemplates.kind, kind));
  return row ? { subject: row.subject, heading: row.heading, body: row.body, button: row.button, footer: row.footer } : EMAIL_KINDS[kind].defaults;
}
const compose = async (to: string, facts: EmailFacts) => renderEmail(to, facts, await emailCopy(facts.kind), siteUrl());

/**
 * A storage notice is claimed in the database before it is sent (a conditional update only one
 * caller can win), which sets its *WarnedAt and marks it pending. It stays pending until Resend
 * takes it; the scheduler sends pending ones again under the same idempotency key, built from
 * *WarnedAt, so a send that went through but timed out is not delivered twice.
 */
type User = typeof schema.users.$inferSelect;

async function deliverUsageWarning(u: User) {
  const users = schema.users, warnedAt = u.usageWarnedAt!;
  // No address any more, or warnings turned off: nothing to send.
  if (!u.email || u.usageWarnPercent === null) return db().update(users).set({ usageWarnPending: false }).where(eq(users.id, u.id));
  const quota = quotaBytes(u.blocks);
  await send(await compose(u.email, { kind: 'usage_warning', usedBytes: u.usedBytes, quota, threshold: u.usageWarnPercent }),
    `usage-warning/${u.id}/${warnedAt.getTime()}`);
  await db().update(users).set({ usageWarnPending: false }).where(and(eq(users.id, u.id), eq(users.usageWarnedAt, warnedAt)));
}

async function deliverStorageFull(u: User) {
  const users = schema.users, warnedAt = u.fullWarnedAt!;
  if (!u.email) return db().update(users).set({ fullPending: false }).where(eq(users.id, u.id));
  await send(await compose(u.email, { kind: 'storage_full', usedBytes: u.usedBytes, quota: quotaBytes(u.blocks) }),
    `storage-full/${u.id}/${warnedAt.getTime()}`);
  await db().update(users).set({ fullPending: false }).where(and(eq(users.id, u.id), eq(users.fullWarnedAt, warnedAt)));
}

/** After a usage measurement: the storage warning, or re-arming it once usage has dropped well below. */
export async function checkUsageWarning(userId: string) {
  const users = schema.users, mine = eq(users.id, userId);
  const [u] = await db().select().from(users).where(mine);
  if (!u) return;
  const step = usageWarningStep({ usedBytes: u.usedBytes, quota: quotaBytes(u.blocks), percent: u.usageWarnPercent, warned: !!u.usageWarnedAt });
  // Re-arming also drops a warning not sent yet: it no longer applies.
  if (step === 'rearm') await db().update(users).set({ usageWarnedAt: null, usageWarnPending: false }).where(mine);
  if (step !== 'send' || !emailEnabled() || !u.email || u.usageWarnPercent === null) return;
  const [claimed] = await db().update(users).set({ usageWarnedAt: new Date(), usageWarnPending: true })
    .where(and(mine, isNull(users.usageWarnedAt))).returning();
  if (claimed) await deliverUsageWarning(claimed);
}

/**
 * Upload outcomes from the gateway: an upload that worked arms the next "storage full" email (and
 * drops one not sent yet, which no longer applies), and a refusal for lack of space sends it if
 * armed. Successes are taken first, as the gateway lists a tenant in both only when the refusal
 * came after. An email that fails stays pending for the scheduler.
 */
export async function recordUploadOutcomes(stored: string[], full: string[]) {
  const users = schema.users;
  // A tenant refused again after the upload that worked keeps an email not sent yet: it still applies.
  const recovered = stored.filter((t) => !full.includes(t)), refusedAgain = stored.filter((t) => full.includes(t));
  // Uploads work again: armed, and an email not sent yet is dropped, whether or not it was armed already.
  if (recovered.length) await db().update(users).set({ fullArmed: true, fullPending: false })
    .where(and(inArray(users.tenant, recovered), or(eq(users.fullArmed, false), eq(users.fullPending, true))));
  if (refusedAgain.length) await db().update(users).set({ fullArmed: true }).where(and(inArray(users.tenant, refusedAgain), eq(users.fullArmed, false)));
  if (!emailEnabled()) return;
  for (const tenant of full) {
    const now = new Date();
    const [claimed] = await db().update(users).set({ fullArmed: false, fullWarnedAt: now, fullPending: true })
      .where(and(eq(users.tenant, tenant), isNotNull(users.email), eq(users.fullArmed, true),
        or(isNull(users.fullWarnedAt), lt(users.fullWarnedAt, new Date(now.getTime() - FULL_EMAIL_GAP_MS)))))
      .returning();
    if (claimed) await deliverStorageFull(claimed).catch((error) => console.error(error)); // the others in the batch still get theirs
  }
}

/**
 * From the scheduler: storage emails that were claimed but not sent (Resend failed or timed out),
 * and warnings that are due but were never claimed, as when a measurement's check failed.
 */
export async function retryStorageEmails() {
  if (!emailEnabled()) return;
  const users = schema.users;
  const pending = await db().select().from(users).where(or(eq(users.usageWarnPending, true), eq(users.fullPending, true)));
  for (const u of pending) {
    if (u.usageWarnPending) await deliverUsageWarning(u).catch((error) => console.error(error));
    if (u.fullPending) await deliverStorageFull(u).catch((error) => console.error(error));
  }
  const unclaimed = await db().select().from(users)
    .where(and(isNotNull(users.tenant), isNotNull(users.email), isNotNull(users.usageWarnPercent), isNull(users.usageWarnedAt)));
  for (const u of unclaimed) {
    if (usageWarningStep({ usedBytes: u.usedBytes, quota: quotaBytes(u.blocks), percent: u.usageWarnPercent, warned: false }) !== 'send') continue;
    await checkUsageWarning(u.id).catch((error) => console.error(error));
  }
}

/** Claims a notice, then sends it; if sending fails the claim is undone, for the next run to retry. */
async function claimAndSend(claim: () => Promise<boolean>, undo: () => Promise<unknown>, email: Email, key: string) {
  if (!(await claim())) return false;
  try { await send(email, key); return true; } catch (error) { await undo(); throw error; }
}

/** From the scheduler: one email per active access key that expires within EXPIRY_NOTICE_MS. */
export async function warnExpiringKeys() {
  if (!emailEnabled()) return 0;
  const keys = schema.accessKeys, users = schema.users, now = new Date();
  const due = await db().select({ id: keys.id, label: keys.label, expiresAt: keys.expiresAt, email: users.email })
    .from(keys).innerJoin(users, eq(keys.userId, users.id))
    .where(and(isNull(keys.revokedAt), isNull(keys.expiryWarnedAt), gt(keys.expiresAt, now),
      lte(keys.expiresAt, new Date(now.getTime() + EXPIRY_NOTICE_MS)), isNotNull(users.email)));
  let sent = 0;
  for (const k of due) {
    const mine = eq(keys.id, k.id), at = new Date();
    try {
      if (await claimAndSend(
        async () => (await db().update(keys).set({ expiryWarnedAt: at }).where(and(mine, isNull(keys.expiryWarnedAt))).returning({ id: keys.id })).length > 0,
        () => db().update(keys).set({ expiryWarnedAt: null }).where(and(mine, eq(keys.expiryWarnedAt, at))),
        await compose(k.email!, { kind: 'key_expiry', label: k.label, id: k.id, expiresAt: k.expiresAt! }),
        `key-expiry/${k.id}`, // one per key, so a retry after a timeout is not sent twice
      )) sent++;
    } catch (error) { console.error(error); }
  }
  return sent;
}
