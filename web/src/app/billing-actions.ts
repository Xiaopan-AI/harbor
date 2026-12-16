'use server';
import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, schema } from '@/db';
import { audit } from '@/lib/internal';
import { LIVE_STATUSES, maxBlocksFor, planTotal, withinWithdrawal } from '@/lib/plans';
import { requireTenant } from '@/lib/session';
import { addBlock, billingEnabled, cancelAndRefund, checkoutUrl, portalUrl, previewAddBlock, previewRefund, removeBlock } from '@/lib/stripe';

export type BillingState = { error?: string; done?: string; dueNowCents?: number; prorationDate?: number; target?: number; alreadyPaid?: boolean;
  refundCents?: number; until?: string; from?: number; operation?: string };

const failed = (error: unknown, fallback: string): BillingState =>
  ({ error: error instanceof Error && /limit|subscription|payment|plan/i.test(error.message) ? error.message : fallback });

export async function startCheckout() {
  const user = await requireTenant();
  if (!billingEnabled()) redirect('/billing');
  if (user.subscriptionStatus && LIVE_STATUSES.has(user.subscriptionStatus)) redirect('/billing');
  redirect(await checkoutUrl(user));
}

export async function openPortal() {
  const user = await requireTenant();
  if (!billingEnabled()) redirect('/billing');
  redirect(await portalUrl(user));
}

/** Two steps: "preview" shows the prorated charge, "confirm" makes it. */
export async function addBlockAction(_: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireTenant();
  let payUrl: string | undefined;
  try {
    if (form.get('step') !== 'confirm') {
      const preview = await previewAddBlock(user);
      return { dueNowCents: preview.dueNowCents, prorationDate: preview.prorationDate, target: preview.blocks, alreadyPaid: preview.alreadyPaid };
    }
    const prorationDate = Number(form.get('prorationDate'));
    // The quoted price is only honoured for a short while.
    if (!Number.isInteger(prorationDate) || Math.abs(Date.now() / 1000 - prorationDate) > 600) return { error: 'That quote expired. Try again.' };
    const target = Number(form.get('target'));
    if (!Number.isInteger(target) || target < 1) return { error: 'That quote expired. Try again.' };
    ({ payUrl } = await addBlock(user, target, prorationDate));
  } catch (error) { return failed(error, 'Storage could not be added. Nothing was charged; try again in a minute.'); }
  if (payUrl) redirect(payUrl); // the bank wants the customer to confirm the payment
  revalidatePath('/billing');
  revalidatePath('/dashboard');
  return { done: 'Added 250 GB.' };
}

export async function removeBlockAction(_: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireTenant();
  if (form.get('step') !== 'confirm') return { until: user.periodEnd?.toISOString(), from: user.subscribedBlocks, operation: randomUUID() };
  const from = Number(form.get('from')), operation = String(form.get('operation') ?? '');
  if (!Number.isInteger(from) || !/^[0-9a-f-]{36}$/.test(operation)) return { error: 'Something changed. Try again.' };
  try {
    const { until } = await removeBlock(user, from, operation);
    revalidatePath('/billing');
    return { done: `Removed 250 GB from your next bill. You keep it until ${until?.toISOString().slice(0, 10) ?? 'the end of this period'}.` };
  } catch (error) { return failed(error, 'Storage could not be removed. Try again in a minute.'); }
}

const Request = z.object({ blocks: z.number().int().min(5).max(400), note: z.string().trim().max(500) });

export async function requestCapacityAction(_: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireTenant();
  const input = Request.safeParse({ blocks: Number(form.get('blocks')), note: String(form.get('note') ?? '') });
  if (!input.success) return { error: 'Choose how much storage you need in total.' };
  if (input.data.blocks <= maxBlocksFor(user.maxBlocks)) return { error: 'You can already add that much yourself.' };
  const [pending] = await db().select({ id: schema.capacityRequests.id }).from(schema.capacityRequests)
    .where(and(eq(schema.capacityRequests.userId, user.id), eq(schema.capacityRequests.status, 'pending')));
  if (pending) return { error: 'You already have a request waiting for review.' };
  await db().insert(schema.capacityRequests).values({ userId: user.id, blocks: input.data.blocks, note: input.data.note || null });
  await audit(user.id, 'billing.request_capacity', { blocks: input.data.blocks });
  revalidatePath('/billing');
  return { done: 'Request sent. You can add the storage here once it is approved.' };
}

/** EU-style 14-day withdrawal: the subscription ends now and the unused time is refunded. */
export async function withdrawAction(_: BillingState, form: FormData): Promise<BillingState> {
  const user = await requireTenant();
  if (!user.subscriptionStatus || !LIVE_STATUSES.has(user.subscriptionStatus)) return { error: 'There is no active subscription to withdraw from.' };
  if (!withinWithdrawal(user.subscriptionStartedAt)) return { error: 'The 14-day withdrawal period has ended. You can still cancel at the end of the month.' };
  try {
    if (form.get('step') !== 'confirm') return { refundCents: planTotal((await previewRefund(user, 'unused')).lines) };
    const result = await cancelAndRefund(user, 'unused', { actor: 'customer', reason: '14-day withdrawal' });
    revalidatePath('/billing');
    revalidatePath('/dashboard');
    return result.failed.length
      ? { error: 'Your subscription has ended, but part of the refund did not go through. We have been notified and will complete it.' }
      : { done: 'Your subscription has ended. The refund and a credit note are on their way to your email.' };
  } catch (error) { return failed(error, 'The withdrawal could not be completed. Try again in a minute.'); }
}
