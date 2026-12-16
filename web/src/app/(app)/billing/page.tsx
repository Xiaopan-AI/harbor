import type { Metadata } from 'next';
import { and, desc, eq } from 'drizzle-orm';
import { db, schema } from '@/db';
import { openPortal, startCheckout } from '../../billing-actions';
import { AddBlock, RemoveBlock, RequestCapacity, Withdraw } from '../../billing-forms';
import { BLOCK_CENTS, FIRST_STEP_CENTS, formatEuros, LIVE_STATUSES, maxBlocksFor, MIN_PAID_BLOCKS, monthlyCents, WITHDRAWAL_DAYS, withinWithdrawal } from '@/lib/plans';
import { formatBytes, quotaBytes } from '@/lib/quota';
import { requireTenant } from '@/lib/session';
import { billingEnabled } from '@/lib/stripe';

export const metadata: Metadata = { title: 'Billing' };

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '—');

export default async function Billing({ searchParams }: { searchParams: Promise<{ checkout?: string }> }) {
  const user = await requireTenant();
  const { checkout } = await searchParams;
  const live = !!user.subscriptionStatus && LIVE_STATUSES.has(user.subscriptionStatus);
  const [total, unit] = formatBytes(quotaBytes(user.blocks)).split(' ');
  const [request] = await db().select().from(schema.capacityRequests)
    .where(and(eq(schema.capacityRequests.userId, user.id), eq(schema.capacityRequests.status, 'pending')))
    .orderBy(desc(schema.capacityRequests.createdAt)).limit(1);
  const atLimit = user.subscribedBlocks >= maxBlocksFor(user.maxBlocks);
  return (
    <div className="stack lg">
      <h1>Billing</h1>
      <section className="stack" aria-label="Storage allowance">
        <div className="row" style={{ alignItems: 'baseline' }}>
          <span className="big">{total}</span>
          <span className="muted" style={{ fontSize: 16 }}>{unit} · {live ? `${formatEuros(monthlyCents(user.subscribedBlocks))} / month + VAT` : 'free tier'}</span>
        </div>
        {live && (
          <p className="muted">
            {user.cancelAt ? `Your plan ends on ${day(user.cancelAt)}, then you return to the free 256 MB.` : `Renews on ${day(user.periodEnd)}.`}
            {user.heldUntil && user.heldBlocks > user.subscribedBlocks && ` You keep ${formatBytes(quotaBytes(user.heldBlocks))} until ${day(user.heldUntil)}; your next bill covers ${formatBytes(quotaBytes(user.subscribedBlocks))}.`}
          </p>
        )}
      </section>

      {!billingEnabled() ? (
        <p className="panel">Paid storage is not on sale yet. You will be able to buy it here.</p>
      ) : !live ? (
        <section className="panel stack" aria-label="Buy storage">
          {user.subscriptionStatus === 'unpaid' && <p className="error">Your last payment failed, so your account is on the free tier. Update your card to restore your storage.</p>}
          {checkout === 'done' && <p role="status">Payment received. Your storage appears here within a minute; refresh the page.</p>}
          <h2>500 GB for {formatEuros(FIRST_STEP_CENTS)} / month + VAT</h2>
          <p className="muted">Then {formatEuros(BLOCK_CENTS)} / month + VAT for each further 250 GB, up to 1 TB without review. VAT for your country is shown before you pay. Cancel any time; you can withdraw within {WITHDRAWAL_DAYS} days for a refund of the unused time.</p>
          <div className="row">
            <form action={startCheckout}><button className="btn primary" type="submit">Get 500 GB</button></form>
            {user.subscriptionStatus === 'unpaid' && <form action={openPortal}><button className="btn" type="submit">Update card</button></form>}
          </div>
        </section>
      ) : (
        <>
          {user.subscriptionStatus === 'past_due' && <p className="panel error">Your last payment failed. Stripe will retry it; update your card to keep your storage.</p>}
          <section className="panel stack" aria-label="Change storage">
            <h2>Change storage</h2>
            <p className="muted">Each 250 GB costs {formatEuros(BLOCK_CENTS)} / month + VAT. Added storage is charged for the rest of this month straight away; removed storage stays yours until the month you paid for ends.</p>
            {user.cancelAt ? <p className="small muted">Resume your plan in the billing portal to change storage.</p> : (
              <div className="row" style={{ alignItems: 'flex-start' }}>
                {!atLimit ? <AddBlock monthlyLabel={`${formatEuros(monthlyCents(user.subscribedBlocks + 1))} / month + VAT`} />
                  : request ? <p className="pill plain">More storage requested: pending review</p>
                  : <RequestCapacity minBlocks={maxBlocksFor(user.maxBlocks) + 1} />}
                {user.subscribedBlocks > MIN_PAID_BLOCKS && <RemoveBlock />}
              </div>
            )}
          </section>
          <section className="stack" aria-label="Payments">
            <div className="row">
              <form action={openPortal}><button className="btn" type="submit">Card, invoices and cancellation</button></form>
            </div>
            {/* Withdrawing ends the plan now with a refund, unlike a scheduled cancellation, so it stays offered. */}
            {withinWithdrawal(user.subscriptionStartedAt) && (
              <Withdraw deadline={day(new Date(user.subscriptionStartedAt!.getTime() + WITHDRAWAL_DAYS * 86_400_000))} />
            )}
          </section>
        </>
      )}
    </div>
  );
}
