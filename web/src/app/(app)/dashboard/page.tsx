import type { Metadata } from 'next';
import { AppLink } from '../../analytics';
import { BucketRow } from '../../explorer';
import { NewBucket, UsageWarningSetting } from '../../forms';
import { env } from '@/lib/env';
import { emailEnabled } from '@/lib/notify';
import { formatBytes, quotaBytes } from '@/lib/quota';
import { requireTenant } from '@/lib/session';

export const metadata: Metadata = { title: 'Storage' };

export default async function Dashboard() {
  const user = await requireTenant();
  const quota = quotaBytes(user.blocks);
  const percent = Math.min(100, Math.round((user.usedBytes / quota) * 100));
  const [usedValue, usedUnit] = formatBytes(user.usedBytes).split(' ');
  return (
    <div className="stack lg">
      <h1>Storage</h1>
      <section className="stack" aria-label="Usage">
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <div className="row" style={{ alignItems: 'baseline' }}>
            <span className="big">{usedValue}</span>
            <span className="muted" style={{ fontSize: 16 }}>{usedUnit} used of {formatBytes(quota)}</span>
          </div>
          <AppLink className="btn primary" href="/billing">Add storage</AppLink>
        </div>
        <div className="meter" role="img" aria-label={`${percent} percent of storage used`}><div style={{ width: `${percent}%` }} /></div>
        <div className="row between small muted">
          <span>{formatBytes(Math.max(0, quota - user.usedBytes))} free · {user.blocks ? `${user.blocks} block${user.blocks > 1 ? 's' : ''}` : 'free trial'}</span>
          <span>{user.usageMeasuredAt ? `Measured ${user.usageMeasuredAt.toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'Not measured yet'}</span>
        </div>
        {emailEnabled() && (
          <div className="stack" style={{ gap: 4 }}>
            <UsageWarningSetting percent={user.usageWarnPercent} />
            <p className="small muted">We also email you whenever an upload is refused because your storage is full.</p>
          </div>
        )}
      </section>

      <section className="panel stack" aria-label="Connection details">
        <h2 className="eyebrow">Connect an S3 client</h2>
        <div className="facts">
          <div><span className="small muted">Endpoint</span><span className="mono">{env().S3_ENDPOINT}</span></div>
          <div><span className="small muted">Region</span><span className="mono">us-east-1</span></div>
          <div><span className="small muted">Addressing</span><span className="mono">path-style</span></div>
        </div>
        <p className="small muted">Sign requests with one of your <AppLink href="/keys">access keys</AppLink>.</p>
      </section>

      <section className="stack" aria-label="Buckets">
        <div className="row between" style={{ alignItems: 'flex-end' }}><h2>Buckets</h2><NewBucket /></div>
        {user.buckets.length === 0 && !user.trashBytes && !user.trashOldestAt ? (
          <p className="panel muted">No buckets yet. Create one here, or let your S3 client create it.</p>
        ) : (
          <div className="table-wrap">
            <table className="buckets">
              <thead><tr><th scope="col">Name</th><th scope="col" className="num">Objects</th><th scope="col" className="num">Size</th><th scope="col"><span className="small" style={{ visibility: 'hidden' }}>Actions</span></th></tr></thead>
              <tbody>
                {user.buckets.map((b) => <BucketRow key={b.name} bucket={b} />)}
                {(user.trashBytes > 0 || user.trashOldestAt) && <BucketRow trash bucket={{ name: 'Trash', bytes: user.trashBytes, objects: 0 }} />}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted">Everything here is encrypted at rest with keys unique to your account. Sizes update a few minutes after a write. Files that read-and-write keys delete or upload over stay in the trash for 30 days, and count toward your storage until then.</p>
      </section>
    </div>
  );
}
