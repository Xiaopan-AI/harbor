'use client';
import { usePathname } from 'next/navigation';
import { signOutAction } from '../actions';
import { AppLink } from '../analytics';
import type { AdminCounts } from '@/lib/admin-counts';

const links = [['/dashboard', 'Overview'], ['/keys', 'Access keys'], ['/billing', 'Billing']] as const;

export function NavLinks() {
  const path = usePathname();
  return (
    <div className="nav-links">
      {links.map(([href, label]) => <AppLink key={href} className="nav-link" href={href} aria-current={path === href ? 'page' : undefined}>{label}</AppLink>)}
    </div>
  );
}

/** Bottom of the sidebar: the signed-in email, then Admin (owner only) and Sign out, styled like the links above. */
export function NavFoot({ admin, counts, email }: { admin: boolean; counts: AdminCounts | null; email: string | null }) {
  const path = usePathname();
  const total = counts ? counts.reviews + counts.waitlist : 0;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  // Shown on hover (desktop): each kind of pending matter on its own line. Zero in total: no badge.
  const lines = !counts || !total ? [] : [
    counts.reviews > 0 && plural(counts.reviews, 'storage request to review', 'storage requests to review'),
    counts.waitlist > 0 && plural(counts.waitlist, 'person waiting for an invite', 'people waiting for an invite'),
  ].filter((l): l is string => !!l);
  return (
    <div className="nav-foot">
      {email && <span className="nav-email">{email}</span>}
      {admin && (
        <AppLink className="nav-link nav-admin" href="/admin" aria-current={path === '/admin' ? 'page' : undefined}
          aria-label={lines.length ? `Admin: ${lines.join(', ')}` : undefined}>
          Admin{total > 0 && <>
            <span className="badge" aria-hidden="true">{total > 99 ? '99+' : total}</span>
            <span className="nav-tip" aria-hidden="true">{lines.map((l) => <span key={l}>{l}</span>)}</span>
          </>}
        </AppLink>
      )}
      <form action={signOutAction}><button className="nav-link" type="submit">Sign out</button></form>
    </div>
  );
}
