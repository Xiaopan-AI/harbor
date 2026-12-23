'use server';
import { revalidatePath } from 'next/cache';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '@/db';
import { newInviteCode } from '@/lib/ids';
import { forgetWaitlistCount } from '@/lib/admin-counts';
import { audit } from '@/lib/internal';
import { emailEnabled, inviteFromWaitlist, waitlistConfig } from '@/lib/notify';
import { formatEuros, planTotal } from '@/lib/plans';
import { requireAdmin } from '@/lib/session';
import { COPY_FIELDS, COPY_MAX, EMAIL_KINDS, isEmailKind, type EmailCopy } from '@/lib/storage-emails';
import { cancelAndRefund, previewRefund, stripe } from '@/lib/stripe';
import { listWaitlist } from '@/lib/waitlist';

export type AdminState = { error?: string; done?: string; codes?: string[]; refundCents?: number };

export async function decideRequestAction(form: FormData) {
  const admin = await requireAdmin();
  const id = Number(form.get('id'));
  const approve = form.get('decision') === 'approve';
  await db().transaction(async (tx) => {
    const [request] = await tx.update(schema.capacityRequests).set({ status: approve ? 'approved' : 'declined', decidedAt: new Date() })
      .where(and(eq(schema.capacityRequests.id, id), eq(schema.capacityRequests.status, 'pending'))).returning();
    if (!request) return;
    if (approve) await tx.update(schema.users).set({ maxBlocks: sql`greatest(coalesce(${schema.users.maxBlocks}, 0), ${request.blocks})` })
      .where(eq(schema.users.id, request.userId));
    await tx.insert(schema.auditLog).values({ userId: request.userId, action: approve ? 'admin.approve_capacity' : 'admin.decline_capacity',
      detail: { by: admin.id, blocks: request.blocks } });
  });
  revalidatePath('/admin');
}

/** Two steps, like the customer's own withdrawal: preview the amount, then cancel and refund. */
export async function refundAction(_: AdminState, form: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const mode = form.get('mode') === 'period' ? 'period' : 'unused';
  const [user] = await db().select().from(schema.users).where(eq(schema.users.id, String(form.get('userId'))));
  if (!user?.stripeSubscriptionId) return { error: 'That account has no subscription.' };
  try {
    if (form.get('step') !== 'confirm') return { refundCents: planTotal((await previewRefund(user, mode)).lines) };
    const result = await cancelAndRefund(user, mode, { actor: `admin:${admin.id}`, reason: String(form.get('reason') || 'Refund by harbr.one') });
    revalidatePath('/admin');
    return result.failed.length ? { error: `Cancelled; refunds failed for ${result.failed.join(', ')}. Retry to finish.` }
      : { done: `Cancelled and refunded ${formatEuros(result.refundedCents)}.` };
  } catch (error) { return { error: error instanceof Error ? error.message : 'Refund failed.' }; }
}

export async function createInvitesAction(_: AdminState, form: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const count = Number(form.get('count'));
  if (!Number.isInteger(count) || count < 1 || count > 20) return { error: 'Create 1 to 20 codes at a time.' };
  const note = String(form.get('note') ?? '').trim().slice(0, 200) || null;
  const codes = Array.from({ length: count }, newInviteCode);
  await db().insert(schema.invites).values(codes.map((code) => ({ code, note })));
  await audit(admin.id, 'admin.create_invites', { count, note });
  revalidatePath('/admin');
  return { codes };
}

const Coupon = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,30}$/, 'Codes are 3 to 30 letters, digits or hyphens.'),
  kind: z.enum(['percent', 'amount']),
  value: z.number().positive('Enter a discount.'),
  duration: z.enum(['once', 'repeating', 'forever']),
  months: z.number().int().min(1).max(36),
  maxRedemptions: z.number().int().min(0).max(100_000),
  expires: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
});

/** A Stripe coupon plus the customer-facing promotion code, entered at checkout. */
export async function createCouponAction(_: AdminState, form: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const client = stripe();
  if (!client) return { error: 'Billing is not configured.' };
  const input = Coupon.safeParse({ code: form.get('code'), kind: form.get('kind'), value: Number(form.get('value')), duration: form.get('duration'),
    months: Number(form.get('months') || 1), maxRedemptions: Number(form.get('maxRedemptions') || 0), expires: String(form.get('expires') ?? '') });
  if (!input.success) return { error: input.error.issues[0].message };
  const c = input.data;
  if (c.kind === 'percent' && c.value > 100) return { error: 'A percentage discount cannot exceed 100.' };
  const expiresAt = c.expires ? Math.floor(new Date(`${c.expires}T23:59:59Z`).getTime() / 1000) : undefined;
  if (expiresAt && expiresAt * 1000 < Date.now()) return { error: 'The expiry date has passed.' };
  try {
    const coupon = await client.coupons.create({ name: c.code,
      ...(c.kind === 'percent' ? { percent_off: c.value } : { amount_off: Math.round(c.value * 100), currency: 'eur' }),
      duration: c.duration, ...(c.duration === 'repeating' ? { duration_in_months: c.months } : {}) });
    await client.promotionCodes.create({ promotion: { type: 'coupon', coupon: coupon.id }, code: c.code,
      ...(c.maxRedemptions ? { max_redemptions: c.maxRedemptions } : {}), ...(expiresAt ? { expires_at: expiresAt } : {}) });
  } catch (error) { return { error: error instanceof Error ? error.message : 'Stripe refused the coupon.' }; }
  await audit(admin.id, 'admin.create_coupon', { code: c.code, kind: c.kind, value: c.value, duration: c.duration });
  revalidatePath('/admin');
  return { done: `Code ${c.code} is live.` };
}

export async function deactivateCodeAction(form: FormData) {
  const admin = await requireAdmin();
  const id = String(form.get('id') ?? '');
  const client = stripe();
  if (!client || !id.startsWith('promo_')) return;
  await client.promotionCodes.update(id, { active: false });
  await audit(admin.id, 'admin.deactivate_code', { id });
  revalidatePath('/admin');
}

/** Saves the wording of one automatic email, or with "reset" goes back to the default in code. */
export async function saveEmailCopyAction(_: AdminState, form: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const kind = String(form.get('kind') ?? '');
  if (!isEmailKind(kind)) return { error: 'Unknown email.' };
  const t = schema.emailTemplates;
  if (form.get('reset')) {
    await db().delete(t).where(eq(t.kind, kind));
    await audit(admin.id, 'email.reset', { kind });
    revalidatePath('/admin');
    return { done: 'Back to the default wording.' };
  }
  const copy = {} as EmailCopy;
  for (const field of COPY_FIELDS) {
    const value = String(form.get(field) ?? '').replace(/\r\n/g, '\n').trim();
    if (!value) return { error: `The ${field} cannot be empty.` };
    if (value.length > COPY_MAX[field]) return { error: `The ${field} can be at most ${COPY_MAX[field]} characters.` };
    copy[field] = field === 'body' ? value : value.replace(/\s+/g, ' ');
  }
  const same = COPY_FIELDS.every((f) => copy[f] === EMAIL_KINDS[kind].defaults[f]);
  if (same) await db().delete(t).where(eq(t.kind, kind)); // identical to the default: keep following it
  else await db().insert(t).values({ kind, ...copy }).onConflictDoUpdate({ target: t.kind, set: { ...copy, updatedAt: new Date() } });
  await audit(admin.id, 'email.edit', { kind });
  revalidatePath('/admin');
  return { done: 'Saved. The next email of this kind uses it.' };
}

/** Invites people from the waitlist: the ticked ones, or the next N in line. Only confirmed signups. */
export async function inviteWaitlistAction(_: AdminState, form: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const wl = waitlistConfig();
  if (!wl || !emailEnabled()) return { error: 'Inviting from the waitlist needs WAITLIST_ID, WAITLIST_API_KEY and RESEND_API_KEY.' };
  let waiting;
  try { waiting = await listWaitlist(wl); } catch (error) {
    console.error(error);
    return { error: 'The waitlist could not be reached. Try again in a moment.' };
  }
  const known = new Set((await db().select({ email: schema.invites.email }).from(schema.invites)).map((r) => r.email));
  const open = waiting.filter((w) => w.verified && !known.has(w.email));
  let chosen;
  if (form.get('mode') === 'next') {
    const n = Number(form.get('count'));
    if (!Number.isInteger(n) || n < 1 || n > 50) return { error: 'Invite 1 to 50 people at a time.' };
    chosen = open.slice(0, n);
  } else {
    const ticked = new Set(form.getAll('uuid').map(String));
    if (!ticked.size) return { error: 'Tick the people to invite.' };
    if (ticked.size > 50) return { error: 'Invite 1 to 50 people at a time.' };
    chosen = open.filter((w) => ticked.has(w.uuid));
  }
  if (!chosen.length) return { error: 'Nobody to invite: they may have been invited already, or not confirmed their email yet.' };
  const { invited, failed } = await inviteFromWaitlist(chosen);
  forgetWaitlistCount();
  await audit(admin.id, 'admin.invite_waitlist', { invited, failed });
  revalidatePath('/admin');
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
  return { done: `Invited ${people(invited)}.${failed ? ` ${failed} email${failed === 1 ? '' : 's'} could not be sent yet and will be retried in a few minutes.` : ''}` };
}
