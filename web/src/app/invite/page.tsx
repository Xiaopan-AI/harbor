import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { signOutAction } from '../actions';
import { Brand } from '../brand';
import { InviteForm } from '../forms';
import { requireUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Redeem an invite' };

export default async function Invite() {
  const user = await requireUser();
  if (user.tenant) redirect('/dashboard');
  return (
    <div className="narrow stack" style={{ gap: 28 }}>
      <Brand />
      <div className="stack" style={{ gap: 8 }}>
        <h1>Redeem your invite</h1>
        <p className="muted">harbr.one is invite only for now. Enter your code to get 256 MB of storage.</p>
      </div>
      <InviteForm />
      <form action={signOutAction}><button className="linkish" type="submit">Signed in as {user.email ?? 'your account'}. Sign out</button></form>
    </div>
  );
}
