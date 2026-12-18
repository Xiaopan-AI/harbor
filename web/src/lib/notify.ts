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
 * Each notice is claimed in the database before it is sent (a conditional update only one caller
 * can win), so overlapping runs send it once; if sending fails, the claim is undone and the next
 * run tries again.
 */
async function claimAndSend(claim: () => Promise<boolean>, undo: () => Promise<unknown>, email: Email, key: string) {
  if (!(await claim())) return false;
  try { await send(email, key); return true; } catch (error) { await undo(); throw error; }
}

/** After a usage measurement: the storage warning, or re-arming it once usage has dropped well below. */
export async function checkUsageWarning(userId: string) {
  const users = schema.users, mine = eq(users.id, userId);
  const [u] = await db().select().from(users).where(mine);
  if (!u) return;
  const quota = quotaBytes(u.blocks);
  const step = usageWarningStep({ usedBytes: u.usedBytes, quota, percent: u.usageWarnPercent, warned: !!u.usageWarnedAt });
  if (step === 'rearm') await db().update(users).set({ usageWarnedAt: null }).where(mine);
  if (step !== 'send' || !emailEnabled() || !u.email || u.usageWarnPercent === null) return;
  const at = new Date();
  await claimAndSend(
    async () => (await db().update(users).set({ usageWarnedAt: at }).where(and(mine, isNull(users.usageWarnedAt))).returning({ id: users.id })).length > 0,
    () => db().update(users).set({ usageWarnedAt: null }).where(and(mine, eq(users.usageWarnedAt, at))),
    await compose(u.email, { kind: 'usage_warning', usedBytes: u.usedBytes, quota, threshold: u.usageWarnPercent }),
    `usage-warning/${userId}/${at.getTime()}`,
  );
}

/**
 * Upload outcomes from the gateway: an upload that worked arms the next "storage full" email, and
 * a refusal for lack of space sends it if armed. Successes are taken first, as the gateway lists a
 * tenant in both only when the refusal came after. Returns how many emails could not be sent, so
 * the gateway sends the batch again.
 */
export async function recordUploadOutcomes(stored: string[], full: string[]) {
  const users = schema.users;
  if (stored.length) await db().update(users).set({ fullArmed: true }).where(and(inArray(users.tenant, stored), eq(users.fullArmed, false)));
  if (!emailEnabled()) return 0;
  let unsent = 0;
  for (const tenant of full) {
    const theirs = eq(users.tenant, tenant);
    const [u] = await db().select().from(users).where(theirs);
    if (!u?.email) continue;
    const at = new Date();
    try {
      await claimAndSend(
        async () => (await db().update(users).set({ fullArmed: false, fullWarnedAt: at })
          .where(and(theirs, eq(users.fullArmed, true), or(isNull(users.fullWarnedAt), lt(users.fullWarnedAt, new Date(at.getTime() - FULL_EMAIL_GAP_MS)))))
          .returning({ id: users.id })).length > 0,
        () => db().update(users).set({ fullArmed: true, fullWarnedAt: u.fullWarnedAt }).where(and(theirs, eq(users.fullWarnedAt, at))),
        await compose(u.email, { kind: 'storage_full', usedBytes: u.usedBytes, quota: quotaBytes(u.blocks) }),
        `storage-full/${u.id}/${at.getTime()}`,
      );
    } catch (error) { console.error(error); unsent++; } // the others in the batch still get theirs
  }
  return unsent;
}

/**
 * From the scheduler: storage warnings that are due but not sent, because sending failed after a
 * measurement and nothing has been written since to measure again.
 */
export async function retryUsageWarnings() {
  if (!emailEnabled()) return;
  const users = schema.users;
  const waiting = await db().select().from(users)
    .where(and(isNotNull(users.tenant), isNotNull(users.email), isNotNull(users.usageWarnPercent), isNull(users.usageWarnedAt)));
  for (const u of waiting) {
    if (usageWarningStep({ usedBytes: u.usedBytes, quota: quotaBytes(u.blocks), percent: u.usageWarnPercent, warned: false }) !== 'send') continue;
    await checkUsageWarning(u.id).catch((error) => console.error(error));
  }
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
        `key-expiry/${k.id}`,
      )) sent++;
    } catch (error) { console.error(error); }
  }
  return sent;
}
