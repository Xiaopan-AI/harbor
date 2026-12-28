import test from 'node:test';
import assert from 'node:assert/strict';
import { BADGE_IMAGES, BADGES } from '../src/lib/badges.ts';

test('every badge image host is allowed by the signed-in image policy', () => {
  for (const b of BADGES) assert.ok(BADGE_IMAGES.split(' ').includes(new URL(b.src).origin), b.src);
  assert.doesNotMatch(BADGE_IMAGES, /[/;']$|\s{2}/, 'bare origins only');
});
