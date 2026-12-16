'use client';
import { useActionState, useState } from 'react';
import { createCouponAction, createInvitesAction, refundAction, type AdminState } from './admin-actions';
import { formatEuros } from '@/lib/plans';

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
      {state.codes && <p className="mono" role="status">{state.codes.join('  ')}</p>}
      <Message state={state} />
    </form>
  );
}

export function CouponMaker() {
  const [state, action, pending] = useActionState(createCouponAction, none);
  const [duration, setDuration] = useState('once');
  return (
    <form action={action} className="stack">
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <label htmlFor="coupon-code">Code
          <input id="coupon-code" name="code" type="text" className="mono" placeholder="LAUNCH50" maxLength={30} required />
        </label>
        <label htmlFor="coupon-kind">Discount
          <select id="coupon-kind" name="kind" defaultValue="percent"><option value="percent">Percent</option><option value="amount">Euros</option></select>
        </label>
        <label htmlFor="coupon-value">Value
          <input id="coupon-value" name="value" type="number" min={0.01} step={0.01} style={{ width: 90 }} required />
        </label>
        <label htmlFor="coupon-duration">Applies
          <select id="coupon-duration" name="duration" value={duration} onChange={(e) => setDuration(e.target.value)}>
            <option value="once">First bill</option><option value="repeating">For some months</option><option value="forever">Forever</option>
          </select>
        </label>
        {duration === 'repeating' && (
          <label htmlFor="coupon-months">Months
            <input id="coupon-months" name="months" type="number" min={1} max={36} defaultValue={3} style={{ width: 80 }} />
          </label>
        )}
        <label htmlFor="coupon-max">Max uses
          <input id="coupon-max" name="maxRedemptions" type="number" min={0} placeholder="No limit" style={{ width: 100 }} />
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
