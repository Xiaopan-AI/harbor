// Pages without Google Tag Manager must be reached by full page loads: a client-side <Link> would
// keep running a Tag Manager that an earlier page started.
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
