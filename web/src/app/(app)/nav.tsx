'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { withoutAnalytics } from '../analytics';

const links = [['/dashboard', 'Overview'], ['/keys', 'Access keys'], ['/billing', 'Billing']] as const;

export function NavLinks() {
  const path = usePathname();
  return (
    <div className="nav-links">
      {links.map(([href, label]) => {
        const current = path === href ? 'page' : undefined;
        // A full page load, so a page without analytics never inherits a running Tag Manager.
        return withoutAnalytics(href)
          ? <a key={href} href={href} aria-current={current}>{label}</a>
          : <Link key={href} href={href} aria-current={current}>{label}</Link>;
      })}
    </div>
  );
}
