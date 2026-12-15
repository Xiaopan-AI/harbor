import type { Metadata } from 'next';
import { formatBytes, quotaBytes } from '@/lib/quota';
import { requireTenant } from '@/lib/session';

export const metadata: Metadata = { title: 'Billing' };

export default async function Billing() {
  const user = await requireTenant();
  return (
    <div className="stack lg" style={{ maxWidth: 760 }}>
      <h1>Billing</h1>
      <section className="stack" aria-label="Storage allowance">
        <div className="row" style={{ alignItems: 'baseline' }}>
          <span className="big">{formatBytes(quotaBytes(user.blocks)).split(' ')[0]}</span>
          <span className="muted" style={{ fontSize: 16 }}>{formatBytes(quotaBytes(user.blocks)).split(' ')[1]} · {user.blocks ? `${user.blocks} block${user.blocks > 1 ? 's' : ''}` : 'free trial'}</span>
        </div>
        <p className="muted" style={{ maxWidth: 600 }}>Every account starts with 256 MB free. The first block raises your total to 250 GB, and each further block adds another 250 GB.</p>
      </section>
      <p className="panel">Paid storage blocks are not on sale yet. You will be able to add them here.</p>
    </div>
  );
}
