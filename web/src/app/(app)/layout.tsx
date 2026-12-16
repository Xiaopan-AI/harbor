import { signOutAction } from '../actions';
import { AppLink } from '../analytics';
import { Brand } from '../brand';
import { NavLinks } from './nav';
import { isSuperAdmin, requireTenant } from '@/lib/session';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireTenant();
  const admin = await isSuperAdmin();
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <Brand href="/dashboard" />
        <NavLinks />
        <div className="nav-foot">
          {admin && <AppLink href="/admin">Admin</AppLink>}
          <span>{user.email}</span>
          <form action={signOutAction}><button className="linkish" style={{ padding: 0, fontSize: 13 }} type="submit">Sign out</button></form>
        </div>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
