'use client';
import { useActionState, useEffect, useState } from 'react';
import { createCouponAction, createInvitesAction, inviteWaitlistAction, refundAction, saveEmailCopyAction, type AdminState } from './admin-actions';
import { COPY_MAX, type EmailCopy, type EmailKind } from '@/lib/storage-emails';
import { formatEuros } from '@/lib/plans';
import type { WaitingSignup } from '@/lib/waitlist';

const none: AdminState = {};
const Message = ({ state }: { state: AdminState }) => (
  <>{state.error && <p className="error" role="alert">{state.error}</p>}{state.done && <p className="small" role="status">{state.done}</p>}</>
);

export function RefundForm({ userId }: { userId: string }) {
  const [state, action, pending] = useActionState(refundAction, none);
  const [mode, setMode] = useState<'unused' | 'period'>('unused');
  const [reason, setReason] = useState('');
  const quoted = state.refundCents !== undefined && !state.done && !state.error;
  return (
    <form action={action} className="stack" style={{ minWidth: 0 }}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="step" value={quoted ? 'confirm' : 'preview'} />
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label>Refund
          <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as 'unused' | 'period')} disabled={quoted}>
            <option value="unused">Unused time</option><option value="period">Whole current period</option>
          </select>
        </label>
        <label style={{ flex: '1 1 160px' }}>Reason
          <input name="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="Shown on the credit note" readOnly={quoted} />
        </label>
        {quoted && <input type="hidden" name="mode" value={mode} />}
        <button className={quoted ? 'btn dark' : 'btn'} type="submit" disabled={pending}>
          {quoted ? `Cancel and refund ${formatEuros(state.refundCents ?? 0)}` : 'Preview'}
        </button>
      </div>
      <Message state={state} />
    </form>
  );
}

export function InviteMaker() {
  const [state, action, pending] = useActionState(createInvitesAction, none);
  return (
    <form action={action} className="stack">
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label htmlFor="invite-count">Codes
          <input id="invite-count" name="count" type="number" min={1} max={20} defaultValue={1} style={{ width: 80 }} />
        </label>
        <label htmlFor="invite-note" style={{ flex: '1 1 200px' }}>Note
          <input id="invite-note" name="note" type="text" maxLength={200} placeholder="Who it is for" />
        </label>
        <button className="btn primary" type="submit" disabled={pending}>Create</button>
      </div>
      {state.codes && <p className="mono row" role="status">{state.codes.map((c) => <span key={c} style={{ whiteSpace: 'nowrap' }}>{c}</span>)}</p>}
      <Message state={state} />
    </form>
  );
}

export function CouponMaker() {
  const [state, action, pending] = useActionState(createCouponAction, none);
  const [duration, setDuration] = useState('once');
  return (
    <form action={action} className="stack">
      <div className="form-grid">
        <label htmlFor="coupon-code">Code
          <input id="coupon-code" name="code" type="text" className="mono" placeholder="LAUNCH50" maxLength={30} required />
        </label>
        <label htmlFor="coupon-kind">Discount
          <select id="coupon-kind" name="kind" defaultValue="percent"><option value="percent">Percent</option><option value="amount">Euros</option></select>
        </label>
        <label htmlFor="coupon-value">Value
          <input id="coupon-value" name="value" type="number" min={0.01} step={0.01} required />
        </label>
        <label htmlFor="coupon-duration">Applies
          <select id="coupon-duration" name="duration" value={duration} onChange={(e) => setDuration(e.target.value)}>
            <option value="once">First bill</option><option value="repeating">For some months</option><option value="forever">Forever</option>
          </select>
        </label>
        {duration === 'repeating' && (
          <label htmlFor="coupon-months">Months
            <input id="coupon-months" name="months" type="number" min={1} max={36} defaultValue={3} />
          </label>
        )}
        <label htmlFor="coupon-max">Max uses
          <input id="coupon-max" name="maxRedemptions" type="number" min={0} placeholder="No limit" />
        </label>
        <label htmlFor="coupon-expires">Expires
          <input id="coupon-expires" name="expires" type="date" />
        </label>
        <button className="btn primary" type="submit" disabled={pending}>Create</button>
      </div>
      <Message state={state} />
    </form>
  );
}

/** The wording of one automatic email. The layout, usage bar and links stay as they are in code. */
export function EmailCopyEditor({ kind, copy, customized }: { kind: EmailKind; copy: EmailCopy; customized: boolean }) {
  const [state, action, pending] = useActionState(saveEmailCopyAction, none);
  const id = (f: string) => `email-${kind}-${f}`;
  return (
    // Keyed by the saved words, so the fields show them again after a save or a reset.
    <form key={JSON.stringify(copy)} action={action} className="stack">
      <input type="hidden" name="kind" value={kind} />
      <label htmlFor={id('subject')}>Subject<input id={id('subject')} name="subject" defaultValue={copy.subject} maxLength={COPY_MAX.subject} required /></label>
      <label htmlFor={id('heading')}>Heading<input id={id('heading')} name="heading" defaultValue={copy.heading} maxLength={COPY_MAX.heading} required /></label>
      <label htmlFor={id('body')}>Text, a blank line between paragraphs
        <textarea id={id('body')} name="body" defaultValue={copy.body} maxLength={COPY_MAX.body} rows={5} required />
      </label>
      <div className="form-grid">
        <label htmlFor={id('button')}>Button<input id={id('button')} name="button" defaultValue={copy.button} maxLength={COPY_MAX.button} required /></label>
      </div>
      <label htmlFor={id('footer')}>Why they get it, under the email<textarea id={id('footer')} name="footer" defaultValue={copy.footer} maxLength={COPY_MAX.footer} rows={2} required /></label>
      <div className="row">
        <button className="btn primary" type="submit" disabled={pending}>Save</button>
        <a className="btn" href={`/admin/emails/${kind}`} target="_blank" rel="noopener">Preview saved version</a>
        {customized && <button className="linkish" type="submit" name="reset" value="1" disabled={pending} formNoValidate>Back to default wording</button>}
      </div>
      <Message state={state} />
    </form>
  );
}

/** The waitlist, first in line first: tick people to invite, or invite the next N confirmed. */
export function WaitlistInviter({ waiting, invited }: { waiting: WaitingSignup[]; invited: Record<string, string> }) {
  const [state, action, pending] = useActionState(inviteWaitlistAction, none);
  const [ticked, setTicked] = useState<string[]>([]);
  const open = waiting.filter((w) => w.verified && !invited[w.email]);
  const toggle = (uuid: string, on: boolean) => setTicked((t) => (on ? [...t, uuid] : t.filter((u) => u !== uuid)));
  useEffect(() => { if (state.done) setTicked([]); }, [state]); // invited people lose their tick box
  return (
    <div className="stack">
      <form action={action} className="row" style={{ alignItems: 'flex-end' }}>
        <input type="hidden" name="mode" value="next" />
        <label htmlFor="waitlist-count">Invite the next
          <input id="waitlist-count" name="count" type="number" min={1} max={50} defaultValue={Math.min(5, Math.max(1, open.length))} style={{ width: 80 }} />
        </label>
        <button className="btn primary" type="submit" disabled={pending || !open.length}>Invite in line order</button>
        <span className="small muted">{open.length} confirmed and not invited yet</span>
      </form>
      <form action={action} className="stack">
        <input type="hidden" name="mode" value="selected" />
        <div className="table-wrap"><table style={{ minWidth: 560 }}>
          <thead><tr><th scope="col"><span className="visually-hidden">Invite</span></th><th scope="col">Place</th><th scope="col">Email</th><th scope="col">Referred</th><th scope="col">Joined</th></tr></thead>
          <tbody>{waiting.map((w) => {
            const id = `wl-${w.uuid}`, can = w.verified && !invited[w.email];
            return (
              <tr key={w.uuid}>
                <td>{can && <input id={id} type="checkbox" name="uuid" value={w.uuid} checked={ticked.includes(w.uuid)} onChange={(e) => toggle(w.uuid, e.target.checked)} aria-label={`Invite ${w.email}`} />}</td>
                <td className="num">{w.place ?? '—'}</td>
                <td><label htmlFor={can ? id : undefined} className="small">{w.email}</label>
                  {!w.verified && <span className="small muted"> · email not confirmed</span>}
                  {invited[w.email] && <span className="small muted"> · invited {invited[w.email]}</span>}</td>
                <td className="num">{w.referred}</td>
                <td className="muted small">{w.joinedAt ? w.joinedAt.slice(0, 10) : '—'}</td>
              </tr>);
          })}</tbody>
        </table></div>
        <div className="row"><button className="btn" type="submit" disabled={pending || !ticked.length}>Invite {ticked.length || ''} selected</button></div>
      </form>
      <Message state={state} />
    </div>
  );
}
