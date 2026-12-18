import 'server-only';
import { createHash } from 'node:crypto';
import Stripe from 'stripe';
import { and, eq, isNull, max, sql } from 'drizzle-orm';
import { db, schema } from '@/db';
import { env } from './env';
import { invalidate } from './gateway';
import { checkUsageWarning } from './notify';
import { addBlockStep, entitledBlocks, LIVE_STATUSES, MIN_PAID_BLOCKS, refundPlan, removeBlockStep, syncedHold, type PaidInvoice, type RefundLine, type RefundMode } from './plans';
import type { User } from './session';

let client: Stripe | undefined;
/** Null while paid storage is not on sale (no STRIPE_SECRET_KEY). */
export function stripe(): Stripe | null {
  const key = env().STRIPE_SECRET_KEY;
  if (!key) return null;
  return (client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: 'harbr.one' } }));
}
export const billingEnabled = () => stripe() !== null;
const must = () => stripe() ?? (() => { throw new Error('Billing is not configured.'); })();

const fromUnix = (s: number | null | undefined) => (s ? new Date(s * 1000) : null);
export const idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : v?.id ?? null);

/** The user's Stripe customer, created once and tied to the user's ID. */
export async function ensureCustomer(user: User): Promise<string> {
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await must().customers.create({ email: user.email ?? undefined, metadata: { userId: user.id } },
    { idempotencyKey: `customer-${user.id}` });
  // Another request may have stored one first; keep that one.
  await db().update(schema.users).set({ stripeCustomerId: customer.id })
    .where(and(eq(schema.users.id, user.id), isNull(schema.users.stripeCustomerId)));
  const [row] = await db().select({ id: schema.users.stripeCustomerId }).from(schema.users).where(eq(schema.users.id, user.id));
  return row?.id ?? customer.id;
}

/** The subscription that decides the account's storage: a live one if any, else the newest. */
async function currentSubscription(customerId: string): Promise<Stripe.Subscription | null> {
  const { data } = await must().subscriptions.list({ customer: customerId, status: 'all', limit: 20 });
  const live = data.filter((s) => LIVE_STATUSES.has(s.status) || s.status === 'unpaid');
  // Checkout reuses one open session per customer, so this should not happen; if it does, the
  // newest subscription counts and the others need a refund from the admin panel or Stripe.
  if (live.length > 1) console.error('customer has several live subscriptions', customerId, live.map((s) => s.id).join(','));
  return [...(live.length ? live : data)].sort((a, b) => b.created - a.created)[0] ?? null;
}

type Tx = Parameters<Parameters<ReturnType<typeof db>['transaction']>[0]>[0];
type Locked<T> = { result: T; tenant: string | null };

/**
 * Runs a billing change for one customer while holding that customer's lock, then syncs. Syncs and
 * changes for the same customer therefore never interleave, so an older snapshot cannot overwrite a
 * newer one. The gateway is told only after the transaction commits, so it reads the new state.
 */
async function withCustomer<T>(customerId: string, change?: (tx: Tx) => Promise<T>, event?: { id: string; type: string }): Promise<T | undefined> {
  const { result, tenant } = await db().transaction(async (tx): Promise<Locked<T | undefined>> => {
    // A webhook waits a few seconds at most, then fails and is sent again by Stripe: the several
    // webhooks of one checkout must not hold the pool's connections while a slow sync runs.
    if (event) await tx.execute(sql`set local lock_timeout = '5s'`);
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${customerId}`}))`);
    if (!change) {
      // A webhook event is marked as handled in the same transaction as its sync, so the mark and
      // the result commit together; if either fails, Stripe's retry runs the event again.
      if (event) {
        const [fresh] = await tx.insert(schema.stripeEvents).values(event).onConflictDoNothing().returning();
        if (!fresh) return { result: 'duplicate' as T, tenant: null };
      }
      return { result: undefined, tenant: await syncLocked(tx, customerId) };
    }
    const result = await change(tx);
    // The change is already made in Stripe, so its own rows (such as a removed block's hold) must be
    // committed even if this follow-up sync fails; the next webhook syncs again and keeps them.
    try { return { result, tenant: await tx.transaction(async (inner) => syncLocked(inner, customerId)) }; } catch (error) {
      console.error('billing sync after a change failed; the next webhook retries it', customerId, error instanceof Error ? error.message : error);
      return { result, tenant: null };
    }
  });
  if (tenant) {
    await invalidate({ tenant }).catch(() => {}); // the gateway also refreshes on its own
    // A new quota moves the used share: a warning re-arms (or is due) without waiting for a write.
    const [owner] = await db().select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.tenant, tenant));
    if (owner) await checkUsageWarning(owner.id).catch((error) => console.error(error));
  }
  return result;
}

/**
 * Copies the customer's subscription state from Stripe and recomputes the usable blocks.
 * Always reads Stripe afresh, so webhook events may arrive late, twice or out of order.
 */
export const syncCustomer = async (customerId: string, event?: { id: string; type: string }): Promise<'duplicate' | 'synced'> =>
  (await withCustomer<'duplicate'>(customerId, undefined, event)) ?? 'synced';

/** The sync itself, inside the customer's lock. Returns the tenant to refresh if storage changed. */
async function syncLocked(tx: Tx, customerId: string): Promise<string | null> {
  const [user] = await tx.select().from(schema.users).where(eq(schema.users.stripeCustomerId, customerId));
  if (!user) return null;
  const sub = await currentSubscription(customerId);
  const item = sub?.items.data[0];
  const state = {
    stripeSubscriptionId: sub?.id ?? null,
    subscriptionStatus: sub?.status ?? null,
    subscribedBlocks: item?.quantity ?? 0,
    subscriptionStartedAt: fromUnix(sub?.start_date),
    periodEnd: fromUnix(item?.current_period_end),
    cancelAt: fromUnix(sub?.cancel_at),
  };
  // Held blocks belong to the subscription and period they were paid in. Removals recorded for this
  // period count too, in case the hold written with one was rolled back after Stripe applied it.
  const [recorded] = sub && state.periodEnd
    ? await tx.select({ keepBlocks: max(schema.blockRemovals.keepBlocks) }).from(schema.blockRemovals).where(and(
      eq(schema.blockRemovals.userId, user.id), eq(schema.blockRemovals.subscriptionId, sub.id), eq(schema.blockRemovals.until, state.periodEnd)))
    : [];
  const held = syncedHold(
    { blocks: user.heldBlocks, until: user.heldUntil, sameSubscription: !!sub && user.stripeSubscriptionId === sub.id },
    { keepBlocks: recorded?.keepBlocks ?? null, periodEnd: state.periodEnd },
  );
  const blocks = entitledBlocks({ status: state.subscriptionStatus, quantity: state.subscribedBlocks, ...held });
  await tx.update(schema.users).set({ ...state, ...held, blocks }).where(eq(schema.users.id, user.id));
  if (blocks === user.blocks) return null;
  await tx.insert(schema.auditLog).values({ userId: user.id, action: 'billing.blocks', detail: { from: user.blocks, to: blocks, status: state.subscriptionStatus } });
  return user.tenant;
}

/**
 * One payable checkout per customer: an open session is reused (two tabs get the same one), and a
 * new one is created under an idempotency key, so concurrent clicks also share it.
 */
export async function checkoutUrl(user: User): Promise<string> {
  const e = env();
  const customer = await ensureCustomer(user);
  // Back from a checkout before its webhook arrived, the page still offers to buy: a live plan in
  // Stripe sends the customer back instead of starting a second subscription.
  if (LIVE_STATUSES.has((await currentSubscription(customer))?.status ?? '')) return `${e.APP_URL}/billing`;
  const { data: open } = await must().checkout.sessions.list({ customer, status: 'open', limit: 10 });
  const reusable = open.find((s) => s.mode === 'subscription' && s.url && s.expires_at - Date.now() / 1000 > 15 * 60);
  if (reusable?.url) return reusable.url;
  // The key covers concurrent clicks but changes once a checkout completes, so buying again soon
  // after a withdrawal gets a new session instead of Stripe's saved, already-completed one.
  const { data: [last] } = await must().checkout.sessions.list({ customer, status: 'complete', limit: 1 });
  const session = await must().checkout.sessions.create({
    mode: 'subscription',
    customer,
    client_reference_id: user.id,
    line_items: [{ price: e.STRIPE_PRICE_ID!, quantity: MIN_PAID_BLOCKS }],
    subscription_data: { metadata: { userId: user.id } },
    automatic_tax: { enabled: true },
    billing_address_collection: 'required',
    customer_update: { address: 'auto', name: 'auto' },
    tax_id_collection: { enabled: true },
    allow_promotion_codes: true,
    success_url: `${e.APP_URL}/billing?checkout=done`,
    cancel_url: `${e.APP_URL}/billing`,
  }, { idempotencyKey: `checkout-${user.id}-${last?.id ?? 'first'}-${Math.floor(Date.now() / 600_000)}` });
  return session.url!;
}

export async function portalUrl(user: User): Promise<string> {
  const e = env();
  const session = await must().billingPortal.sessions.create({ customer: await ensureCustomer(user), return_url: `${e.APP_URL}/billing`,
    configuration: e.STRIPE_PORTAL_CONFIGURATION });
  return session.url;
}

const customerOf = (user: Pick<User, 'stripeCustomerId'>) => {
  if (!user.stripeCustomerId) throw new Error('No subscription.');
  return user.stripeCustomerId;
};
/** Audit rows written inside a locked change use its transaction, never a second connection. */
const auditIn = (tx: Tx, userId: string, action: string, detail: Record<string, unknown>) => tx.insert(schema.auditLog).values({ userId, action, detail });
const freshUser = async (tx: Tx, id: string) => (await tx.select().from(schema.users).where(eq(schema.users.id, id)))[0];

async function liveItem(user: User, fetched?: Stripe.Subscription) {
  if (!user.stripeSubscriptionId) throw new Error('No subscription.');
  const sub = fetched ?? await must().subscriptions.retrieve(user.stripeSubscriptionId);
  if (!LIVE_STATUSES.has(sub.status) || sub.cancel_at) throw new Error('The subscription is not active.');
  if (sub.pending_update) throw new Error('A previous change is waiting for payment.');
  return { sub, item: sub.items.data[0] };
}

export type AddPreview = { blocks: number; dueNowCents: number; prorationDate: number; alreadyPaid: boolean };

/** What adding one block costs today: a prorated charge for the rest of the period, VAT included. */
export async function previewAddBlock(user: User): Promise<AddPreview> {
  const { sub, item } = await liveItem(user);
  const blocks = (item.quantity ?? 0) + 1;
  const step = addBlockStep({ quantity: blocks - 1, pending: false, target: blocks, held: { blocks: user.heldBlocks, until: user.heldUntil }, maxBlocks: user.maxBlocks });
  if (step === 'over_limit') throw new Error('Over the storage limit.');
  const prorationDate = Math.floor(Date.now() / 1000);
  if (step === 'free') return { blocks, dueNowCents: 0, prorationDate, alreadyPaid: true };
  const preview = await must().invoices.createPreview({ customer: idOf(sub.customer)!, subscription: sub.id,
    subscription_details: { items: [{ id: item.id, quantity: blocks }], proration_behavior: 'always_invoice', proration_date: prorationDate } });
  return { blocks, dueNowCents: preview.amount_due, prorationDate, alreadyPaid: false };
}

/**
 * Adds one block. The block is charged at once and granted only when the payment succeeds; if the
 * bank asks for confirmation, the customer is sent to Stripe's invoice page to finish it.
 */
export const addBlock = async (user: User, target: number, prorationDate: number) =>
  (await withCustomer(customerOf(user), async (tx) => addBlockLocked(tx, await freshUser(tx, user.id), target, prorationDate)))!;

/**
 * `target` is the size the customer confirmed. A repeated confirmation (say, after a lost response)
 * finds the subscription already there and charges nothing more; a confirmation made against a size
 * that has since changed is refused.
 */
async function addBlockLocked(tx: Tx, user: User, target: number, prorationDate: number): Promise<{ payUrl?: string }> {
  if (!user.stripeSubscriptionId) throw new Error('No subscription.');
  const current = await must().subscriptions.retrieve(user.stripeSubscriptionId);
  const step = addBlockStep({ quantity: current.items.data[0]?.quantity ?? 0, pending: !!current.pending_update, target,
    held: { blocks: user.heldBlocks, until: user.heldUntil }, maxBlocks: user.maxBlocks });
  if (step === 'done') return {};
  const { sub, item } = await liveItem(user, current);
  if (step === 'changed') throw new Error('Your plan changed in the meantime. Check the price again.');
  if (step === 'over_limit') throw new Error('Over the storage limit.');
  const blocks = target;
  const key = `add-${sub.id}-to-${target}-${prorationDate}`;
  const alreadyPaid = step === 'free';
  const updated = alreadyPaid
    ? await must().subscriptions.update(sub.id, { items: [{ id: item.id, quantity: blocks }], proration_behavior: 'none' }, { idempotencyKey: key })
    : await must().subscriptions.update(sub.id, { items: [{ id: item.id, quantity: blocks }], proration_behavior: 'always_invoice',
      proration_date: prorationDate, payment_behavior: 'pending_if_incomplete', expand: ['latest_invoice'] }, { idempotencyKey: key });
  await auditIn(tx, user.id, 'billing.add_block', { blocks, alreadyPaid, pending: !!updated.pending_update });
  if (updated.pending_update) {
    const invoice = updated.latest_invoice;
    const url = typeof invoice === 'object' ? invoice?.hosted_invoice_url : null;
    return { payUrl: url ?? undefined };
  }
  return {};
}

/**
 * Removes one block from the next period on; the paid-for block stays usable until then.
 * `from` is the size the customer saw and `operation` identifies this confirmation: repeating it
 * after the change went through only makes sure the hold is stored, and a later, separate removal
 * gets its own operation.
 */
export async function removeBlock(user: User, from: number, operation: string): Promise<{ until: Date | null }> {
  await recordRemoval(user.id, from, operation);
  return (await withCustomer(customerOf(user), async (tx) => removeBlockLocked(tx, await freshUser(tx, user.id), from, operation)))!;
}

/**
 * Records the removal before the customer's lock is taken: this uses its own pooled connection,
 * which must never be requested while a locked transaction holds one, and the record has to
 * survive even if the locked transaction does not commit after Stripe has made the change. It is
 * written only while Stripe really is at `from` blocks this period, so it cannot be forged.
 */
async function recordRemoval(userId: string, from: number, operation: string) {
  const [user] = await db().select().from(schema.users).where(eq(schema.users.id, userId));
  const { sub, item } = await liveItem(user);
  const until = fromUnix(item.current_period_end);
  if ((item.quantity ?? 0) !== from || !until) return; // a repeat, or a stale form: the locked step decides
  // Keep what Stripe says is paid for now, plus a hold only if it belongs to this same period: the
  // stored total can still include last period's hold until the renewal webhook arrives.
  const currentHold = user.stripeSubscriptionId === sub.id && user.heldUntil?.getTime() === until.getTime() ? user.heldBlocks : 0;
  const record = { id: operation, userId, subscriptionId: sub.id, fromBlocks: from, keepBlocks: Math.max(from, currentHold), until };
  const [fresh] = await db().insert(schema.blockRemovals).values(record).onConflictDoNothing().returning({ id: schema.blockRemovals.id });
  if (fresh) return;
  // A repeat of this same confirmation is fine; an operation ID reused for another removal is not.
  const [seen] = await db().select().from(schema.blockRemovals).where(eq(schema.blockRemovals.id, operation));
  if (!seen || seen.userId !== userId || seen.subscriptionId !== sub.id || seen.fromBlocks !== from || seen.until.getTime() !== until.getTime())
    throw new Error('Something changed. Try again.');
}

async function removeBlockLocked(tx: Tx, user: User, from: number, operation: string): Promise<{ until: Date | null }> {
  const { sub, item } = await liveItem(user);
  const quantity = item.quantity ?? 0;
  const until = fromUnix(item.current_period_end);
  if (!until) throw new Error('Could not read your billing period. Try again in a minute.');
  // Only a removal recorded for this user, subscription, starting size and period counts.
  const [recorded] = await tx.select().from(schema.blockRemovals).where(and(eq(schema.blockRemovals.id, operation),
    eq(schema.blockRemovals.userId, user.id), eq(schema.blockRemovals.subscriptionId, sub.id), eq(schema.blockRemovals.fromBlocks, from)));
  if (!recorded || recorded.until.getTime() !== until.getTime()) throw new Error('Your plan changed in the meantime. Check again.');
  // The hold is written in the same locked transaction as the sync that follows, so no other sync
  // can see the lower quantity without it. It never shrinks a larger hold for the same period.
  const current = user.heldUntil?.getTime() === until.getTime() ? user.heldBlocks : 0;
  const hold = () => tx.update(schema.users).set({ heldBlocks: Math.max(recorded.keepBlocks, current), heldUntil: until }).where(eq(schema.users.id, user.id));
  const step = removeBlockStep(quantity, from);
  if (step === 'done') { await hold(); return { until }; }
  if (step === 'changed') throw new Error('Your plan changed in the meantime. Check again.');
  if (step === 'too_small') throw new Error('500 GB is the smallest paid plan. Cancel instead to return to the free tier.');
  await hold();
  try {
    await must().subscriptions.update(sub.id, { items: [{ id: item.id, quantity: quantity - 1 }], proration_behavior: 'none' },
      { idempotencyKey: `remove-${sub.id}-${quantity}-${operation}` });
  } catch (error) {
    // A lost response may hide a change Stripe made. Keep the hold (by committing) if it did.
    const now = await must().subscriptions.retrieve(sub.id).catch(() => null);
    if (now?.items.data[0]?.quantity !== quantity - 1) throw error;
  }
  await auditIn(tx, user.id, 'billing.remove_block', { blocks: quantity - 1 });
  return { until };
}

/** Paid invoices that can cover service at `anchor` (the cancellation time, or now): those created in the two months before it. */
async function paidInvoices(subscriptionId: string, anchor: Date): Promise<PaidInvoice[]> {
  const since = Math.floor(anchor.getTime() / 1000) - 62 * 86_400;
  // Every page: an approved large account can have far more than 100 paid invoices in a period.
  const data = await must().invoices.list({ subscription: subscriptionId, status: 'paid', created: { gte: since }, limit: 100 })
    .autoPagingToArray({ limit: 10_000 });
  return data.map((invoice) => ({
    id: invoice.id!, amountPaid: invoice.amount_paid, credited: invoice.post_payment_credit_notes_amount,
    lines: invoice.lines.data.map((l) => ({ amount: l.amount, start: l.period.start, end: l.period.end })),
  }));
}

export type RefundPreview = { lines: RefundLine[]; subscriptionId: string };

/** When the service stopped: the cancellation time for an ended subscription, otherwise now. */
const endedAt = (sub: Stripe.Subscription) => (sub.status === 'canceled' ? fromUnix(sub.ended_at ?? sub.canceled_at) : null) ?? new Date();

export async function previewRefund(user: Pick<User, 'stripeSubscriptionId'>, mode: RefundMode): Promise<RefundPreview> {
  if (!user.stripeSubscriptionId) throw new Error('No subscription.');
  const sub = await must().subscriptions.retrieve(user.stripeSubscriptionId);
  const ended = endedAt(sub);
  return { lines: refundPlan(await paidInvoices(sub.id, ended), mode, ended), subscriptionId: sub.id };
}

/**
 * Ends the subscription now and refunds through credit notes, so each refund carries its VAT
 * correction and the customer gets a credit note by email. Safe to repeat: the refund is measured
 * from the cancellation time and earlier credits count towards it, so a retry only completes what
 * failed.
 */
export const cancelAndRefund = async (user: User, mode: RefundMode, by: { actor: string; reason: string }) =>
  (await withCustomer(customerOf(user), (tx) => cancelAndRefundLocked(tx, user, mode, by)))!;

async function cancelAndRefundLocked(tx: Tx, user: User, mode: RefundMode, by: { actor: string; reason: string }) {
  if (!user.stripeSubscriptionId) throw new Error('No subscription.');
  let sub = await must().subscriptions.retrieve(user.stripeSubscriptionId);
  if (sub.status !== 'canceled') sub = await must().subscriptions.cancel(sub.id, { prorate: false, invoice_now: false,
    cancellation_details: { comment: by.reason } });
  const ended = endedAt(sub);
  // From here the plan is already cancelled: a failure must not throw, or the audit row is rolled
  // back and the customer, now without a live plan, cannot retry. It is recorded as failed, for an
  // admin to finish from the refund form (a retry only completes what is missing).
  let invoices: PaidInvoice[];
  try { invoices = await paidInvoices(sub.id, ended); } catch (error) {
    console.error('refund: listing invoices failed after the cancellation', sub.id, error);
    await auditIn(tx, user.id, 'billing.cancel_refund', { mode, by: by.actor, lines: [], failed: ['invoices'] });
    return { refundedCents: 0, failed: ['invoices'] };
  }
  const lines = refundPlan(invoices, mode, ended);
  const failed: string[] = [];
  const memo = createHash('sha256').update(by.reason).digest('hex').slice(0, 12);
  for (const line of lines) {
    // The key names the invoice's credited total before this refund: a retry of the same refund
    // reuses it, while a further refund (say, the rest of the period after the unused time) gets a
    // new one.
    const before = invoices.find((i) => i.id === line.invoiceId)?.credited ?? 0;
    try {
      await must().creditNotes.create({ invoice: line.invoiceId, amount: line.cents, refund_amount: line.cents,
        reason: 'order_change', memo: by.reason }, { idempotencyKey: `refund-${line.invoiceId}-${before}-${line.cents}-${memo}` });
    } catch (error) { console.error('refund: credit note failed', line.invoiceId, error); failed.push(line.invoiceId); }
  }
  await auditIn(tx, user.id, 'billing.cancel_refund', { mode, by: by.actor, lines, failed });
  return { refundedCents: lines.filter((l) => !failed.includes(l.invoiceId)).reduce((s, l) => s + l.cents, 0), failed };
}
