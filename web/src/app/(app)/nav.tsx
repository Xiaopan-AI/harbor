'use client';
import { usePathname } from 'next/navigation';
import { signOutAction } from '../actions';
import { AppLink } from '../analytics';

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
export function NavFoot({ admin, email }: { admin: boolean; email: string | null }) {
  const path = usePathname();
  return (
    <div className="nav-foot">
      {email && <span className="nav-email">{email}</span>}
      {admin && <AppLink className="nav-link" href="/admin" aria-current={path === '/admin' ? 'page' : undefined}>Admin</AppLink>}
      <form action={signOutAction}><button className="nav-link" type="submit">Sign out</button></form>
    </div>
  );
}
