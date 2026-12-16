import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone', // self-contained server for the Docker image
  poweredByHeader: false,
  // `npm run typecheck` runs in CI on every pull request, so the deploy build skips a second pass.
  typescript: { ignoreBuildErrors: true },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
    ] }];
  },
};
export default config;
