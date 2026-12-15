import { redirect } from 'next/navigation';
import { signInAction } from './actions';
import { Brand } from './brand';
import { currentUser } from '@/lib/session';
import { env } from '@/lib/env';

export default async function Landing() {
  if (await currentUser()) redirect('/dashboard');
  return (
    <div className="landing">
      <header className="row between">
        <Brand />
        <form action={signInAction}><button className="btn" type="submit">Sign in</button></form>
      </header>
      <section className="hero">
        <div className="stack" style={{ gap: 24 }}>
          <h1>A quiet place for your backups.</h1>
          <p className="muted" style={{ fontSize: 18, maxWidth: 480 }}>
            S3-compatible storage for database dumps and server backups. Point Coolify, Dokploy, restic or rclone at one endpoint and forget about it.
          </p>
          <form action={signInAction} className="row">
            <button className="btn primary" type="submit">Redeem an invite</button>
            <span className="muted small">256 MB free. Invite only for now.</span>
          </form>
        </div>
        <div className="terminal mono">{`# any S3 client
endpoint   ${env().S3_ENDPOINT}
region     us-east-1
bucket     database-backups
secret     shown once, then gone`}</div>
      </section>
      <section className="features" aria-label="What you get">
        <div className="stack" style={{ gap: 8 }}><h2>Encrypted at rest</h2><p className="muted">File contents and names are encrypted with keys unique to your account before they reach the storage provider.</p></div>
        <div className="stack" style={{ gap: 8 }}><h2>Keys you control</h2><p className="muted">Create a key per server, make it read only or give it an expiry, and revoke it in one click.</p></div>
        <div className="stack" style={{ gap: 8 }}><h2>Private by default</h2><p className="muted">Nothing is public. Share a file with a signed link that expires within 7 days.</p></div>
      </section>
    </div>
  );
}
