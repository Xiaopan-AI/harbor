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

/** Bottom of the sidebar: Admin (owner only), the signed-in email, and Sign out, styled like the links above. */
export function NavFoot({ admin, email }: { admin: boolean; email: string | null }) {
  const path = usePathname();
  return (
    <div className="nav-foot">
      {admin && <AppLink className="nav-link" href="/admin" aria-current={path === '/admin' ? 'page' : undefined}>Admin</AppLink>}
      {email && <span className="nav-email">{email}</span>}
      <form action={signOutAction}><button className="nav-link" type="submit">Sign out</button></form>
    </div>
  );
}
