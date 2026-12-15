'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [['/dashboard', 'Overview'], ['/keys', 'Access keys'], ['/billing', 'Billing']] as const;

export function NavLinks() {
  const path = usePathname();
  return (
    <div className="nav-links">
      {links.map(([href, label]) => <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>{label}</Link>)}
    </div>
  );
}
