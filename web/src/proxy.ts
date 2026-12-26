import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy, sessionCookie } from '@/lib/csp';

/** A fresh nonce per page, which Next.js puts on its own scripts and the layout passes to Tag Manager. */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const csp = contentSecurityPolicy(nonce, request.cookies.has(sessionCookie()));
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('content-security-policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('content-security-policy', csp);
  return response;
}

// Pages only: not API routes, build assets, or prefetches (which render no scripts of their own).
export const config = {
  matcher: [{ source: '/((?!api|_next/static|_next/image|brand|favicon.ico|robots.txt|sitemap.xml).*)',
    missing: [{ type: 'header', key: 'next-router-prefetch' }, { type: 'header', key: 'purpose', value: 'prefetch' }] }],
};
