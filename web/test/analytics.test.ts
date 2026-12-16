// Pages without Google Tag Manager must be entered and left by full page loads: a client-side
// <Link> in either direction would share one page with a running Tag Manager.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../src/', import.meta.url);
const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));

test('no client-side links to the access keys page', () => {
  for (const f of files) {
    const src = readFileSync(new URL(f, root), 'utf8');
    assert.doesNotMatch(src, /<Link[^>]*href=["'{`]*\/keys\b/, `${f}: link to /keys with <a>, not <Link>`);
    assert.doesNotMatch(src, /router\.push\(['"`]\/keys/, `${f}: navigate to /keys with a full page load`);
  }
});

test('links that can appear on pages without analytics use AppLink', () => {
  // The signed-in shell (logo and navigation) and the keys page itself render on /keys.
  const shell = ['app/brand.tsx', 'app/(app)/layout.tsx', 'app/(app)/nav.tsx'];
  const keys = files.filter((f) => f.startsWith('app/(app)/keys/'));
  for (const f of [...shell, ...keys]) {
    assert.doesNotMatch(readFileSync(new URL(f, root), 'utf8'), /from 'next\/link'/, `${f}: use AppLink, not next/link`);
  }
});
