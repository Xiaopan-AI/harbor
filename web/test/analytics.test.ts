// Pages without Google Tag Manager must be entered and left by full page loads: a client-side
// <Link> in either direction would share one page with a running Tag Manager.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../src/', import.meta.url);
const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));

test('no client-side links to pages without analytics', () => {
  for (const f of files) {
    const src = readFileSync(new URL(f, root), 'utf8');
    for (const page of ['keys', 'admin']) {
      assert.doesNotMatch(src, new RegExp(`<Link[^>]*href=["'{\`]*/${page}\\b`), `${f}: link to /${page} with <a>, not <Link>`);
      assert.doesNotMatch(src, new RegExp(`router\\.push\\(['"\`]/${page}`), `${f}: navigate to /${page} with a full page load`);
    }
  }
});

test('links that can appear on pages without analytics use AppLink', () => {
  // The signed-in shell (logo and navigation) renders on /keys and /admin, as do those pages' own files.
  const shell = ['app/brand.tsx', 'app/(app)/layout.tsx', 'app/(app)/nav.tsx'];
  const excluded = files.filter((f) => f.startsWith('app/(app)/keys/') || f.startsWith('app/(app)/admin/') || /^app\/admin-[a-z]+\.tsx$/.test(f));
  for (const f of [...shell, ...excluded]) {
    assert.doesNotMatch(readFileSync(new URL(f, root), 'utf8'), /from 'next\/link'/, `${f}: use AppLink, not next/link`);
  }
});
