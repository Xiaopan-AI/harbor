import { Brand } from '../brand';
import { NavFoot, NavLinks } from './nav';
import { isSuperAdmin, requireTenant } from '@/lib/session';
import { versionLabel } from '@/lib/version';
import { indexable } from '@/lib/site';
import { version } from '../../../package.json';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireTenant();
  const admin = await isSuperAdmin();
  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <div className="nav-head">
          <Brand href="/dashboard" />
          <span className="nav-version mono">{versionLabel(version, indexable() ? undefined : process.env.SOURCE_COMMIT)}</span>
        </div>
        <NavLinks />
        <NavFoot admin={admin} email={user.email} />
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
