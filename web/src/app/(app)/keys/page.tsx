import type { Metadata } from 'next';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { revokeKey } from '../../actions';
import { KeyCreator } from '../../forms';
import { db, schema } from '@/db';
import { requireTenant } from '@/lib/session';

export const metadata: Metadata = { title: 'Access keys' };
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : 'Never');

export default async function Keys() {
  const user = await requireTenant();
  const keys = await db().select().from(schema.accessKeys)
    .where(and(eq(schema.accessKeys.userId, user.id), isNull(schema.accessKeys.revokedAt))).orderBy(desc(schema.accessKeys.createdAt));
  return (
    <div className="stack lg">
      <div className="stack" style={{ gap: 6 }}>
        <h1>Access keys</h1>
        <p className="muted">Every key reaches all of your buckets. Give each server its own so you can revoke one without breaking the others.</p>
      </div>
      <KeyCreator activeIds={keys.map((k) => k.id)} />
      {keys.length > 0 && (
        <div className="table-wrap">
          <table style={{ minWidth: 680 }}>
            <thead><tr><th scope="col">Label</th><th scope="col">Access key ID</th><th scope="col">Access</th><th scope="col">Last used</th><th scope="col">Expires</th><th scope="col"><span className="small" style={{ visibility: 'hidden' }}>Actions</span></th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <th scope="row" style={{ fontWeight: 500 }}>{k.label}</th>
                  <td className="mono" style={{ fontSize: 14 }}>{k.id}</td>
                  <td><span className={k.readOnly ? 'pill plain' : 'pill'}>{k.readOnly ? 'Read only' : 'Read and write'}</span></td>
                  <td className="muted">{day(k.lastUsedAt)}</td>
                  <td className="muted">{k.expiresAt && k.expiresAt <= new Date() ? 'Expired' : day(k.expiresAt)}</td>
                  <td className="num"><form action={revokeKey}><input type="hidden" name="id" value={k.id} /><button className="linkish" type="submit">Revoke</button></form></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="small muted">Revoking a key takes effect immediately.</p>
    </div>
  );
}
