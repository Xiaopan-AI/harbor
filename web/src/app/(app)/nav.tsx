'use client';
import { usePathname } from 'next/navigation';
import { AppLink } from '../analytics';

const links = [['/dashboard', 'Overview'], ['/keys', 'Access keys'], ['/billing', 'Billing']] as const;

export function NavLinks() {
  const path = usePathname();
  return (
    <div className="nav-links">
      {links.map(([href, label]) => <AppLink key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</AppLink>)}
    </div>
  );
}
