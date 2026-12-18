import type { Metadata } from 'next';
import { count, desc, eq, ilike, isNotNull, isNull, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import { db, schema } from '@/db';
import { decideRequestAction, deactivateCodeAction } from '../../admin-actions';
import { CouponMaker, EmailCopyEditor, InviteMaker, RefundForm, WaitlistInviter } from '../../admin-forms';
import { formatEuros, maxBlocksFor } from '@/lib/plans';
import { day, formatBytes, quotaBytes } from '@/lib/quota';
import { emailEnabled, waitlistAdmin } from '@/lib/notify';
import { listWaitlist, type WaitingSignup } from '@/lib/waitlist';
import { requireAdmin } from '@/lib/session';
import { percent, usageStats } from '@/lib/stats';
import { EMAIL_KINDS, type EmailKind } from '@/lib/storage-emails';
import { stripe } from '@/lib/stripe';

export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } };

const TB = (blocks: number) => formatBytes(quotaBytes(blocks));

function describe(code: Stripe.PromotionCode) {
  const coupon = typeof code.promotion.coupon === 'object' ? code.promotion.coupon : null;
  if (!coupon) return '';
  const off = coupon.percent_off ? `${coupon.percent_off}% off` : `${formatEuros(coupon.amount_off ?? 0)} off`;
  const span = coupon.duration === 'repeating' ? `for ${coupon.duration_in_months} months` : coupon.duration === 'once' ? 'first bill' : 'forever';
  return `${off}, ${span}`;
}

const CUSTOMERS_SHOWN = 200;

export default async function Admin({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin();
  const q = (await searchParams).q?.trim() ?? '';
  const u = schema.users, r = schema.capacityRequests;
  const paying = sql<boolean>`${u.blocks} > 0`;
  const [requests, customers, invites, groups, [{ waiting }], templates] = await Promise.all([
    db().select({ id: r.id, blocks: r.blocks, note: r.note, createdAt: r.createdAt, email: u.email, current: u.subscribedBlocks })
      .from(r).innerJoin(u, eq(u.id, r.userId)).where(eq(r.status, 'pending')).orderBy(r.createdAt),
    // Newest first; a search by email reaches older accounts (% and _ are matched literally).
    db().select().from(u).where(q ? ilike(u.email, `%${q.replace(/[\\%_]/g, '\\$&')}%`) : undefined)
      .orderBy(desc(u.createdAt)).limit(CUSTOMERS_SHOWN),
    db().select().from(schema.invites).orderBy(desc(schema.invites.createdAt)).limit(20),
    db().select({ paying, accounts: count(), usedBytes: sql<number>`coalesce(sum(${u.usedBytes}), 0)::float8`, blocks: sql<number>`coalesce(sum(${u.blocks}), 0)::int` })
      .from(u).where(isNotNull(u.tenant)).groupBy(paying),
    db().select({ waiting: count() }).from(u).where(isNull(u.tenant)),
    db().select().from(schema.emailTemplates),
  ]);
  // The waitlist, when getwaitlist's API key is set; people already invited are marked with the day.
  const wl = waitlistAdmin();
  let queue: WaitingSignup[] = [], waitlistError = false;
  const invited: Record<string, string> = {};
  if (wl) {
    try { queue = await listWaitlist(wl); } catch (error) { console.error(error); waitlistError = true; }
    const rows = await db().select({ email: schema.invites.email, createdAt: schema.invites.createdAt }).from(schema.invites).where(isNotNull(schema.invites.email));
    for (const r of rows) invited[r.email!] = day(r.createdAt);
  }
  // People invited but not yet offboarded (getwaitlist was unreachable) are left out of the list.
  const notInvited = queue.filter((w) => !invited[w.email]), stillListed = queue.length - notInvited.length;
  const usage = usageStats(groups);
  const all = usage[2];
  const client = stripe();
  let codes: Stripe.PromotionCode[] = [], stripeError = false;
  if (client) {
    try { codes = (await client.promotionCodes.list({ active: true, limit: 50, expand: ['data.promotion.coupon'] })).data; } catch { stripeError = true; }
  }
  return (
    <div className="stack lg admin">
      <h1>Admin</h1>

      <section className="panel stack" aria-label="Usage">
        <h2>Usage</h2>
        <div className="facts">
          <div><span className="small muted">Stored</span><span className="big">{formatBytes(all.usedBytes)}</span></div>
          <div><span className="small muted">Allotted</span><span className="big">{formatBytes(all.allottedBytes)}</span></div>
          <div><span className="small muted">Accounts</span><span className="big">{all.accounts}</span></div>
        </div>
        <div className="meter" role="img" aria-label={`${percent(all.usedShare)} of allotted space in use`}><div style={{ width: `${Math.min(100, all.usedShare * 100)}%` }} /></div>
        <div className="table-wrap"><table style={{ minWidth: 640 }}>
          <thead><tr><th scope="col">Accounts</th><th scope="col" className="num">Number</th><th scope="col" className="num">Stored</th><th scope="col" className="num">Allotted</th><th scope="col" className="num">In use</th><th scope="col" className="num">Stored each</th><th scope="col" className="num">Allotted each</th></tr></thead>
          <tbody>{usage.map((r) => (
            <tr key={r.label}>
              <th scope="row" style={{ fontWeight: 500 }}>{r.label}</th>
              <td className="num">{r.accounts}</td><td className="num">{formatBytes(r.usedBytes)}</td><td className="num">{formatBytes(r.allottedBytes)}</td>
              <td className="num">{percent(r.usedShare)}</td><td className="num">{formatBytes(r.avgUsedBytes)}</td><td className="num">{formatBytes(r.avgAllottedBytes)}</td>
            </tr>))}
          </tbody>
        </table></div>
        <p className="small muted">Counts accounts with a redeemed invite; {waiting} more signed in without one. Stored sizes are the latest measurement for each account. Averages are per account in each row.</p>
      </section>

      <section className="panel stack" aria-label="Pending reviews">
        <h2>Pending reviews</h2>
        {requests.length === 0 ? <p className="muted">Nothing waiting.</p> : (
          <div className="table-wrap"><table style={{ minWidth: 640 }}>
            <thead><tr><th scope="col">Account</th><th scope="col">Now</th><th scope="col">Asks for</th><th scope="col">Note</th><th scope="col">Sent</th><th scope="col"><span className="visually-hidden">Decision</span></th></tr></thead>
            <tbody>{requests.map((q) => (
              <tr key={q.id}>
                <th scope="row" style={{ fontWeight: 500 }}>{q.email}</th>
                <td>{TB(q.current)}</td><td>{TB(q.blocks)}</td><td className="small note">{q.note ?? '—'}</td><td className="muted">{day(q.createdAt)}</td>
                <td className="num"><div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                  <form action={decideRequestAction}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="decision" value="approve" /><button className="btn primary" type="submit">Approve</button></form>
                  <form action={decideRequestAction}><input type="hidden" name="id" value={q.id} /><input type="hidden" name="decision" value="decline" /><button className="linkish" type="submit">Decline</button></form>
                </div></td>
              </tr>))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="panel stack" aria-label="Customers">
        <h2>Customers</h2>
        <form className="row" role="search" style={{ gap: 8 }}>
          <label htmlFor="customer-search" className="visually-hidden">Search by email</label>
          <input id="customer-search" name="q" type="search" defaultValue={q} placeholder="Search by email" style={{ flex: 1 }} />
          <button type="submit" className="btn">Search</button>
        </form>
        {customers.length === CUSTOMERS_SHOWN && <p className="small muted">Showing the newest {CUSTOMERS_SHOWN}. Search by email to find others.</p>}
        {customers.length === 0 ? <p className="muted">{q ? 'No account matches.' : 'No accounts yet.'}</p> : (
          <div className="rows">{customers.map((c) => (
            <details key={c.id}>
              <summary className="row between" style={{ cursor: 'pointer' }}>
                <span style={{ fontWeight: 500 }}>{c.email ?? c.id}</span>
                <span className="small muted">{!c.tenant ? 'no invite yet' : <>{c.subscriptionStatus ?? 'free trial'} · {TB(c.blocks)} · {formatBytes(c.usedBytes)} used</>} · <span className="nowrap">joined {day(c.createdAt)}</span>{c.cancelAt && <> · <span className="nowrap">ends {day(c.cancelAt)}</span></>}</span>
              </summary>
              <div className="stack" style={{ marginTop: 12 }}>
                {c.stripeCustomerId
                  ? <p className="small muted mono">{c.stripeCustomerId} · {c.stripeSubscriptionId ?? '—'} · subscribed {day(c.subscriptionStartedAt)} · limit {TB(maxBlocksFor(c.maxBlocks))}</p>
                  : <p className="small muted">Has never paid.{c.tenant ? '' : ' Signed in, but has not redeemed an invite.'}</p>}
                {c.stripeSubscriptionId && <RefundForm userId={c.id} />}
                {c.stripeCustomerId && !c.stripeSubscriptionId && <p className="small muted">No subscription.</p>}
                {c.subscriptionStatus === 'canceled' && <p className="small muted">Cancelled. A refund here only completes what an earlier refund left out, measured from the cancellation.</p>}
              </div>
            </details>))}
          </div>
        )}
      </section>

      <section className="panel stack" aria-label="Emails">
        <h2>Emails</h2>
        <p className="small muted">{emailEnabled()
          ? 'Sent automatically through Resend. Edit the words here; the layout, usage bar and links stay as they are. Write {name} to fill in a value.'
          : 'RESEND_API_KEY is not set, so no emails are sent. You can still edit the words for when it is.'}</p>
        <div className="rows">{(Object.keys(EMAIL_KINDS) as EmailKind[]).map((kind) => {
          const k = EMAIL_KINDS[kind], saved = templates.find((t) => t.kind === kind);
          return (
            <details key={kind}>
              <summary className="row between" style={{ cursor: 'pointer' }}>
                <span style={{ fontWeight: 500 }}>{k.name}</span>
                <span className="small muted">{saved ? `edited ${day(saved.updatedAt)}` : 'default wording'}</span>
              </summary>
              <div className="stack" style={{ marginTop: 12 }}>
                <p className="small muted">When: {k.when}</p>
                <p className="small muted">Values: {Object.entries(k.placeholders).map(([name, what], i) => <span key={name}>{i > 0 && ' · '}<span className="mono">{`{${name}}`}</span> {what.toLowerCase()}</span>)}</p>
                <EmailCopyEditor kind={kind} customized={!!saved}
                  copy={saved ? { subject: saved.subject, heading: saved.heading, body: saved.body, button: saved.button, footer: saved.footer } : k.defaults} />
              </div>
            </details>
          );
        })}</div>
      </section>

      {wl && (
        <section className="panel stack" aria-label="Waitlist">
          <h2>Waitlist</h2>
          <p className="small muted">People waiting on getwaitlist, first in line first. Inviting someone creates an invite code, emails it to them, and takes them off the waitlist so everyone behind moves up. Only people who confirmed their email can be invited.</p>
          {!emailEnabled() ? <p className="muted">Set RESEND_API_KEY to send invites.</p>
            : waitlistError ? <p className="error">getwaitlist could not be reached, so the waitlist is not shown.</p>
            : notInvited.length ? <>
                <WaitlistInviter waiting={notInvited.slice(0, 300)} open={notInvited.filter((w) => w.verified).length} />
                {notInvited.length > 300 && <p className="small muted">Showing the first 300 of {notInvited.length} waiting.</p>}
              </>
            : <p className="muted">Nobody is waiting.</p>}
          {stillListed > 0 && <p className="small muted">{stillListed} invited {stillListed === 1 ? 'person is' : 'people are'} still on getwaitlist; they are taken off within a few minutes.</p>}
        </section>
      )}

      <section className="panel stack" aria-label="Invites">
        <h2>Invite codes</h2>
        <InviteMaker />
        <div className="table-wrap"><table style={{ minWidth: 520 }}>
          <thead><tr><th scope="col">Code</th><th scope="col">Note</th><th scope="col">Created</th><th scope="col">Redeemed</th></tr></thead>
          <tbody>{invites.map((i) => (
            <tr key={i.code}><td className="mono">{i.code}</td><td className="small note">{i.note ?? '—'}</td><td className="muted">{day(i.createdAt)}</td><td className="muted">{i.redeemedAt ? day(i.redeemedAt) : 'Not yet'}</td></tr>))}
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
