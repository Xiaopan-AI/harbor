import { test } from 'node:test';
import assert from 'node:assert/strict';
import { versionLabel } from '../src/lib/version.ts';

test('versionLabel', () => {
  assert.equal(versionLabel('0.2.0'), 'v0.2.0');
  assert.equal(versionLabel('0.2.0', ''), 'v0.2.0');
  assert.equal(versionLabel('0.2.0', '381A4926c0b1e2d3f4a5b6c7d8e9f0a1b2c3d4e5'), 'v0.2.0 · 381a492');
  assert.equal(versionLabel('0.2.0', 'main'), 'v0.2.0', 'not a hash');
  assert.equal(versionLabel('0.2.0', '<script>'), 'v0.2.0');
});
