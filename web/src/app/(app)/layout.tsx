import { Brand } from '../brand';
import { NavFoot, NavLinks } from './nav';
import { isSuperAdmin, requireTenant } from '@/lib/session';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireTenant();
  const admin = await isSuperAdmin();
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <Brand href="/dashboard" />
        <NavLinks />
        <NavFoot admin={admin} email={user.email} />
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
