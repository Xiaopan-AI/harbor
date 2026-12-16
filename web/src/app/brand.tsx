import { AppLink } from './analytics';

export function Brand({ href = '/' }: { href?: string }) {
  return (
    <AppLink href={href} className="brand">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="#F5B301" strokeWidth="2">
        <path d="M3 4v14h16V4" /><path d="M8 11h6" />
      </svg>
      harbr.one
      <span className="beta">Beta</span>
    </AppLink>
  );
}
