'use client';
import { useActionState, useState } from 'react';
import { addBlockAction, removeBlockAction, requestCapacityAction, withdrawAction, type BillingState } from './billing-actions';
import { formatEuros } from '@/lib/plans';

const none: BillingState = {};
const Message = ({ state }: { state: BillingState }) => (
  <>{state.error && <p className="error" role="alert">{state.error}</p>}{state.done && <p className="small" role="status">{state.done}</p>}</>
);

export function AddBlock({ monthlyLabel }: { monthlyLabel: string }) {
  const [state, action, pending] = useActionState(addBlockAction, none);
  const quoted = state.prorationDate !== undefined && !state.done && !state.error;
  return (
    <div className="stack">
      {quoted ? (
        <form action={action} className="panel stack">
          <p>{state.alreadyPaid
            ? 'This 250 GB is already paid for this month, so nothing is charged now.'
            : <>Pay <strong>{formatEuros(state.dueNowCents ?? 0)}</strong> now (VAT included) for the rest of this month, then {monthlyLabel} from your next bill.</>}</p>
          <input type="hidden" name="step" value="confirm" />
          <input type="hidden" name="prorationDate" value={state.prorationDate} />
          <input type="hidden" name="target" value={state.target} />
          <div className="row">
            <button className="btn primary" type="submit" disabled={pending}>{pending ? 'Adding…' : 'Confirm and pay'}</button>
            <a className="btn" href="/billing">Cancel</a>
          </div>
        </form>
      ) : (
        <form action={action}>
          <input type="hidden" name="step" value="preview" />
          <button className="btn primary" type="submit" disabled={pending}>{pending ? 'Checking price…' : 'Add 250 GB'}</button>
        </form>
      )}
      <Message state={state} />
    </div>
  );
}

export function RemoveBlock() {
  const [state, action, pending] = useActionState(removeBlockAction, none);
  const asking = state.until !== undefined && !state.done && !state.error;
  return (
    <div className="stack">
      {asking ? (
        <form action={action} className="panel stack">
          <input type="hidden" name="from" value={state.from} />
          <input type="hidden" name="operation" value={state.operation} />
          <p>Your next bill drops by 250 GB. You keep the storage until {state.until?.slice(0, 10) ?? 'the end of this period'}; if you are using more than the new size by then, uploads stop until you delete files or add storage again.</p>
          <input type="hidden" name="step" value="confirm" />
          <div className="row">
            <button className="btn" type="submit" disabled={pending}>{pending ? 'Removing…' : 'Remove 250 GB'}</button>
            <a className="btn" href="/billing">Keep it</a>
          </div>
        </form>
      ) : (
        <form action={action}><input type="hidden" name="step" value="preview" /><button className="btn" type="submit" disabled={pending}>Remove 250 GB</button></form>
      )}
      <Message state={state} />
    </div>
  );
}

export function RequestCapacity({ minBlocks }: { minBlocks: number }) {
  const [state, action, pending] = useActionState(requestCapacityAction, none);
  const [open, setOpen] = useState(false);
  if (state.done) return <Message state={state} />;
  if (!open) return <button className="btn primary" type="button" onClick={() => setOpen(true)}>Request more storage</button>;
  const options = Array.from({ length: 12 }, (_, i) => minBlocks + i);
  return (
    <form action={action} className="panel stack">
      <p className="small muted">Accounts grow past 1 TB after a quick review. Once approved, you add the storage here as usual.</p>
      <label htmlFor="request-blocks">Total storage needed
        <select id="request-blocks" name="blocks" defaultValue={minBlocks}>
          {options.map((b) => <option key={b} value={b}>{(b * 250 / 1000).toFixed(2).replace(/\.?0+$/, '')} TB</option>)}
        </select>
      </label>
      <label htmlFor="request-note">What is it for? (optional)
        <textarea id="request-note" name="note" maxLength={500} rows={3} />
      </label>
      <div className="row"><button className="btn primary" type="submit" disabled={pending}>Send request</button></div>
      <Message state={state} />
    </form>
  );
}

export function Withdraw({ deadline }: { deadline: string }) {
  const [state, action, pending] = useActionState(withdrawAction, none);
  const asking = state.refundCents !== undefined && !state.done && !state.error;
  if (state.done) return <Message state={state} />;
  return (
    <div className="stack">
      {asking ? (
        <form action={action} className="panel strong stack">
          <p>Your subscription ends now and you return to the free 256 MB. You get back <strong>{formatEuros(state.refundCents ?? 0)}</strong> for the time you have not used. If you store more than 256 MB, uploads stop; you can still download and delete.</p>
          <input type="hidden" name="step" value="confirm" />
          <div className="row">
            <button className="btn dark" type="submit" disabled={pending}>{pending ? 'Withdrawing…' : 'Withdraw and refund'}</button>
            <a className="btn" href="/billing">Keep my plan</a>
          </div>
        </form>
      ) : (
        <form action={action}>
          <input type="hidden" name="step" value="preview" />
          <p className="small muted">You can withdraw from your purchase until {deadline} and get a refund for the unused time.{' '}
            <button className="linkish" type="submit" disabled={pending} style={{ padding: 0 }}>Withdraw from purchase</button></p>
        </form>
      )}
      <Message state={state} />
    </div>
  );
}
