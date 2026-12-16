import type { Metadata } from 'next';
import { desc, eq, isNotNull } from 'drizzle-orm';
import type Stripe from 'stripe';
import { db, schema } from '@/db';
import { decideRequestAction, deactivateCodeAction } from '../../admin-actions';
import { CouponMaker, InviteMaker, RefundForm } from '../../admin-forms';
import { formatEuros } from '@/lib/plans';
import { formatBytes, quotaBytes } from '@/lib/quota';
import { requireAdmin } from '@/lib/session';
import { stripe } from '@/lib/stripe';

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } };

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '—');
const TB = (blocks: number) => formatBytes(quotaBytes(blocks));

function describe(code: Stripe.PromotionCode) {
  const coupon = typeof code.promotion.coupon === 'object' ? code.promotion.coupon : null;
  if (!coupon) return '';
  const off = coupon.percent_off ? `${coupon.percent_off}% off` : `${formatEuros(coupon.amount_off ?? 0)} off`;
  const span = coupon.duration === 'repeating' ? `for ${coupon.duration_in_months} months` : coupon.duration === 'once' ? 'first bill' : 'forever';
  return `${off}, ${span}`;
}

export default async function Admin() {
  await requireAdmin();
  const u = schema.users, r = schema.capacityRequests;
  const [requests, customers, invites] = await Promise.all([
    db().select({ id: r.id, blocks: r.blocks, note: r.note, createdAt: r.createdAt, email: u.email, current: u.subscribedBlocks })
      .from(r).innerJoin(u, eq(u.id, r.userId)).where(eq(r.status, 'pending')).orderBy(r.createdAt),
    db().select().from(u).where(isNotNull(u.stripeCustomerId)).orderBy(desc(u.createdAt)).limit(200),
    db().select().from(schema.invites).orderBy(desc(schema.invites.createdAt)).limit(20),
  ]);
  const client = stripe();
  let codes: Stripe.PromotionCode[] = [], stripeError = false;
  if (client) {
    try { codes = (await client.promotionCodes.list({ active: true, limit: 50, expand: ['data.promotion.coupon'] })).data; } catch { stripeError = true; }
  }
  return (
    <div className="stack lg">
      <h1>Admin</h1>

      <section className="stack" aria-label="Pending reviews">
        <h2>Pending reviews</h2>
        {requests.length === 0 ? <p className="muted">Nothing waiting.</p> : (
          <div className="table-wrap"><table style={{ minWidth: 640 }}>
            <thead><tr><th scope="col">Account</th><th scope="col">Now</th><th scope="col">Asks for</th><th scope="col">Note</th><th scope="col">Sent</th><th scope="col"><span className="visually-hidden">Decision</span></th></tr></thead>
            <tbody>{requests.map((q) => (
              <tr key={q.id}>
                <th scope="row" style={{ fontWeight: 500 }}>{q.email}</th>
                <td>{TB(q.current)}</td><td>{TB(q.blocks)}</td><td className="small">{q.note ?? '—'}</td><td className="muted">{day(q.createdAt)}</td>
                <td className="num"><div className="row" style={{ justifyContent: 'flex-end' }}>
                  <form action={decideRequestAction}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="decision" value="approve" /><button className="btn primary" type="submit">Approve</button></form>
                  <form action={decideRequestAction}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="decision" value="decline" /><button className="linkish" type="submit">Decline</button></form>
                </div></td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="stack" aria-label="Customers">
        <h2>Customers</h2>
        {customers.length === 0 ? <p className="muted">No paying customers yet.</p> : (
          <div className="stack">{customers.map((c) => (
            <details key={c.id} className="panel">
              <summary className="row between" style={{ cursor: 'pointer' }}>
                <span style={{ fontWeight: 500 }}>{c.email ?? c.id}</span>
                <span className="small muted">{c.subscriptionStatus ?? 'no subscription'} · {TB(c.blocks)} · {formatBytes(c.usedBytes)} used · since {day(c.subscriptionStartedAt)}{c.cancelAt ? ` · ends ${day(c.cancelAt)}` : ''}</span>
              </summary>
              <div className="stack" style={{ marginTop: 12 }}>
                <p className="small muted mono">{c.stripeCustomerId} · {c.stripeSubscriptionId ?? '—'} · limit {TB(Math.max(c.maxBlocks ?? 0, 4))}</p>
                {c.stripeSubscriptionId ? <RefundForm userId={c.id} /> : <p className="small muted">No subscription.</p>}
                {c.subscriptionStatus === 'canceled' && <p className="small muted">Cancelled. A refund here only completes what an earlier refund left out, measured from the cancellation.</p>}
              </div>
            </details>))}
          </div>
        )}
      </section>

      <section className="panel stack" aria-label="Invites">
        <h2>Invite codes</h2>
        <InviteMaker />
        <div className="table-wrap"><table style={{ minWidth: 520 }}>
          <thead><tr><th scope="col">Code</th><th scope="col">Note</th><th scope="col">Created</th><th scope="col">Redeemed</th></tr></thead>
          <tbody>{invites.map((i) => (
            <tr key={i.code}><td className="mono">{i.code}</td><td className="small">{i.note ?? '—'}</td><td className="muted">{day(i.createdAt)}</td><td className="muted">{i.redeemedAt ? day(i.redeemedAt) : 'Not yet'}</td></tr>))}
          </tbody>
        </table></div>
      </section>

      <section className="panel stack" aria-label="Discount codes">
        <h2>Discount codes</h2>
        {!client ? <p className="muted">Billing is not configured.</p> : (
          <>
            {stripeError && <p className="error">Stripe could not be reached, so active codes are not listed.</p>}
            <CouponMaker />
            {codes.length > 0 && (
              <div className="table-wrap"><table style={{ minWidth: 560 }}>
                <thead><tr><th scope="col">Code</th><th scope="col">Discount</th><th scope="col">Used</th><th scope="col">Expires</th><th scope="col"><span className="visually-hidden">Actions</span></th></tr></thead>
                <tbody>{codes.map((code) => (
                  <tr key={code.id}>
                    <td className="mono">{code.code}</td><td>{describe(code)}</td>
                    <td>{code.times_redeemed}{code.max_redemptions ? ` / ${code.max_redemptions}` : ''}</td>
                    <td className="muted">{code.expires_at ? day(new Date(code.expires_at * 1000)) : 'Never'}</td>
                    <td className="num"><form action={deactivateCodeAction}><input type="hidden" name="id" value={code.id} /><button className="linkish" type="submit">Turn off</button></form></td>
                  </tr>))}
                </tbody>
              </table></div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
