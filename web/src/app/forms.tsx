'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { createBucketAction, createKey, deleteBucketAction, deleteForeverAction, joinWaitlistAction, redeemInvite, setUsageWarning, type FormState, type WaitlistState } from './actions';
import { WARN_PERCENTS } from '@/lib/storage-emails';
import { editInviteCode } from '@/lib/invite-code';
import { showNewKey } from '@/lib/new-key';

/** An action's outcome under its form: the error, or what was done. */
export const Message = ({ state }: { state: { error?: string; done?: string } }) => (
  <>{state.error && <p className="error" role="alert">{state.error}</p>}{state.done && <p className="small" role="status">{state.done}</p>}</>
);

const none: FormState = {};

export function InviteForm() {
  const [state, action, pending] = useActionState(redeemInvite, none);
  const [code, setCode] = useState('');
  // Writes the dashes in as people type or paste, keeping the cursor where they were editing.
  const format = (input: HTMLInputElement, backspace = false) => {
    const next = editInviteCode(input.value, input.selectionStart ?? input.value.length, backspace);
    if (input.value !== next.value) {
      input.value = next.value;
      input.setSelectionRange(next.cursor, next.cursor);
    }
    setCode(next.value);
  };
  return (
    <form action={action} className="stack">
      <label htmlFor="invite-code">Invite code
        <input id="invite-code" name="code" type="text" className="mono" placeholder="ABCD-EFGH-JKLM" required
          autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={code}
          onChange={(e) => {
            const { isComposing, inputType } = e.nativeEvent as InputEvent;
            // Some keyboards build up a word before committing it; changing the text meanwhile garbles it.
            if (isComposing) setCode(e.target.value); else format(e.target, inputType === 'deleteContentBackward');
          }}
          onCompositionEnd={(e) => format(e.currentTarget)} />
      </label>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <button className="btn primary" type="submit" disabled={pending}>Redeem</button>
    </form>
  );
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(value).then(() => setCopied(true), () => {})}>
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/** The landing page's waitlist band. `refId` is the ?ref= of whoever shared the link, if any. */
export function WaitlistForm({ refId }: { refId?: string }) {
  const [state, action, pending] = useActionState(joinWaitlistAction, {} as WaitlistState);
  const [closed, setClosed] = useState<WaitlistState['joined']>();
  const joined = state.joined !== closed ? state.joined : undefined;
  if (joined) {
    return (
      <div className="waitlist-joined stack" role="status">
        {joined.verified
          ? <p><strong>{joined.place !== null ? `You're #${joined.place.toLocaleString('en')} in line.` : "You're on the list."}</strong> We'll email {joined.email} an invite code when a spot opens.</p>
          : <p><strong>Check your inbox.</strong> We sent a link to {joined.email}. Click it to confirm your email and get your place in line.</p>}
        {joined.referralLink && (
          <div className="stack" style={{ gap: 8 }}>
            <p className="small">Each friend who joins with your link moves you up the line.</p>
            <div className="row" style={{ gap: 8 }}><span className="secret mono">{joined.referralLink}</span><CopyButton value={joined.referralLink} /></div>
          </div>
        )}
        <button type="button" className="linkish" style={{ alignSelf: 'flex-start' }} onClick={() => setClosed(joined)}>Use another email</button>
      </div>
    );
  }
  return (
    <form action={action} className="stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8 }}>
        <label htmlFor="waitlist-email" className="visually-hidden">Email</label>
        <input id="waitlist-email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required
          defaultValue={state.email} style={{ flex: '1 1 220px' }} />
        <button className="btn dark" type="submit" disabled={pending}>{pending ? 'Joining…' : 'Join the waitlist'}</button>
      </div>
      {/* Hidden from people and screen readers; bots that fill in every field give themselves away. */}
      <div aria-hidden="true" className="hp"><label>Leave this empty<input name="hp_field" type="text" tabIndex={-1} autoComplete="off" /></label></div>
      {refId && <input type="hidden" name="ref" value={refId} />}
      {state.error && <p className="error" role="alert">{state.error}</p>}
      <p className="small">Joined already? Enter your email again to see your place in line.</p>
    </form>
  );
}

/** activeIds: the account's unrevoked keys, as the server last rendered them. */
export function KeyCreator({ activeIds }: { activeIds: string[] }) {
  const [state, action, pending] = useActionState(createKey, none);
  const [dismissed, setDismissed] = useState<string | null>(null);
  // The newest key once it has appeared among the active keys; if it later drops out of that
  // list it was revoked, and its secret must not stay on screen.
  const [seen, setSeen] = useState<string | null>(null);
  if (state.created && seen !== state.created.id && activeIds.includes(state.created.id)) setSeen(state.created.id);
  const created = state.created && showNewKey(state.created.id, { dismissed, seen, activeIds }) ? state.created : null;
  return (
    <div className="stack">
      {created && (
        <section className="panel strong stack" aria-label="New key">
          <div>
            <h2>Key created for {created.label}</h2>
            <p className="error">Copy the secret now. It is shown once and cannot be recovered.</p>
          </div>
          <div className="row"><span className="small muted" style={{ flex: '0 0 130px' }}>Access key ID</span><span className="secret mono">{created.id}</span><CopyButton value={created.id} /></div>
          <div className="row"><span className="small muted" style={{ flex: '0 0 130px' }}>Secret access key</span><span className="secret mono">{created.secret}</span><CopyButton value={created.secret} /></div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn dark" onClick={() => setDismissed(created.id)}>I have saved the secret</button>
          </div>
        </section>
      )}
      <form action={action} className="panel row" style={{ alignItems: 'flex-end' }}>
        <label htmlFor="key-label" style={{ flex: '1 1 200px' }}>Label
          <input id="key-label" name="label" type="text" placeholder="my-server" maxLength={60} required />
        </label>
        <label htmlFor="key-access">Access
          <select id="key-access" name="access" defaultValue="write" aria-describedby="key-access-help">
            <option value="write">Read and write</option><option value="append">Read and add</option><option value="read">Read only</option>
          </select>
        </label>
        <label htmlFor="key-expires">Expires
          <select id="key-expires" name="expires" defaultValue="0"><option value="0">Never</option><option value="30">In 30 days</option><option value="90">In 90 days</option><option value="365">In 1 year</option></select>
        </label>
        <button className="btn primary" type="submit" disabled={pending}>Create key</button>
        <p id="key-access-help" className="small muted" style={{ flex: '1 1 100%', margin: 0 }}>
          With <strong>Read and write</strong>, files the app deletes or uploads over go to your trash for 30 days, where only you can restore them or delete them for good. <strong>Read and add</strong> uploads new files but never deletes or replaces one: choose it for an app that never removes old backups itself.
        </p>
        {state.error && <p className="error" role="alert" style={{ flex: '1 1 100%' }}>{state.error}</p>}
      </form>
    </div>
  );
}

export function NewBucket() {
  const [state, action, pending] = useActionState(createBucketAction, none);
  return (
    <form action={action} className="row" style={{ alignItems: 'flex-end' }}>
      <label htmlFor="bucket-name">New bucket
        <input id="bucket-name" name="name" type="text" className="mono" placeholder="my-bucket" pattern="[a-z0-9][a-z0-9\-]{1,61}[a-z0-9]" required />
      </label>
      <button className="btn" type="submit" disabled={pending}>{pending ? 'Creating…' : 'Create'}</button>
      {state.error && <p className="error" role="alert" style={{ flex: '1 1 100%' }}>{state.error}</p>}
    </form>
  );
}

export function DeleteBucket({ name }: { name: string }) {
  const [state, action, pending] = useActionState(deleteBucketAction, none);
  const dialog = useRef<HTMLDialogElement>(null);
  const submitted = useRef(false);
  useEffect(() => { if (submitted.current && !pending && !state.error) dialog.current?.close(); }, [pending, state]);
  return (
    <>
      <button type="button" className="linkish" onClick={() => dialog.current?.showModal()}>Delete</button>
      <dialog ref={dialog} aria-labelledby={`delete-${name}`}>
        <form action={(data) => { submitted.current = true; action(data); }} className="stack">
          <h2 id={`delete-${name}`}>Delete {name}?</h2>
          <p>Every object in this bucket is deleted permanently. This cannot be undone.</p>
          <input type="hidden" name="name" value={name} />
          <label htmlFor={`confirm-${name}`}>Type the bucket name to confirm
            <input id={`confirm-${name}`} name="confirm" type="text" className="mono" autoComplete="off" required />
          </label>
          {state.error && <p className="error" role="alert">{state.error}</p>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="btn dark" disabled={pending}>{pending ? 'Deleting…' : 'Delete bucket'}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** Dashboard: empties the trash for good, after a confirmation. */
export function EmptyTrash() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const empty = async () => {
    setPending(true);
    const result = await deleteForeverAction(null, true).catch(() => ({ error: 'The trash could not be emptied. Try again in a minute.' }));
    setPending(false); setError(result.error);
    if (!result.error) dialog.current?.close();
  };
  return (
    <>
      <button type="button" className="linkish" onClick={() => dialog.current?.showModal()}>Empty</button>
      <dialog ref={dialog} aria-labelledby="empty-trash">
        <div className="stack">
          <h2 id="empty-trash">Empty the trash?</h2>
          <p>Everything in the trash is deleted permanently. This cannot be undone.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="button" className="btn dark" disabled={pending} onClick={empty}>{pending ? 'Emptying…' : 'Empty trash'}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}

/** Storage page: when to email a storage warning. Saves as soon as a choice is made. */
export function UsageWarningSetting({ percent }: { percent: number | null }) {
  return (
    <form action={setUsageWarning} className="row" style={{ gap: 8 }}>
      <label htmlFor="usage-warning" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--ink)' }}>Email me when storage passes
        <select id="usage-warning" name="percent" defaultValue={percent === null ? 'off' : String(percent)}
          onChange={(e) => e.currentTarget.form?.requestSubmit()} style={{ minHeight: 36 }}>
          {WARN_PERCENTS.map((p) => <option key={p} value={p}>{p}%</option>)}
          <option value="off">Never</option>
        </select>
      </label>
      <noscript><button className="btn" type="submit">Save</button></noscript>
    </form>
  );
}
