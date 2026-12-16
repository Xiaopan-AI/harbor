import { test } from 'node:test';
import assert from 'node:assert/strict';
import { percent, usageStats } from '../src/lib/stats.ts';
import { BLOCK_BYTES, FREE_BYTES } from '../src/lib/quota.ts';

test('usageStats: totals, allotments and averages per group', () => {
  const [free, paying, all] = usageStats([
    { paying: false, accounts: 4, usedBytes: 2 * FREE_BYTES, blocks: 0 },
    { paying: true, accounts: 2, usedBytes: 100 * FREE_BYTES, blocks: 5 },
  ]);
  assert.deepEqual(free, { label: 'Free', accounts: 4, usedBytes: 2 * FREE_BYTES, allottedBytes: 4 * FREE_BYTES, avgUsedBytes: FREE_BYTES / 2, avgAllottedBytes: FREE_BYTES, usedShare: 0.5 });
  assert.equal(paying.allottedBytes, 5 * BLOCK_BYTES);
  assert.equal(paying.avgUsedBytes, 50 * FREE_BYTES);
  assert.equal(paying.avgAllottedBytes, 2.5 * BLOCK_BYTES);
  assert.equal(all.accounts, 6);
  assert.equal(all.usedBytes, 102 * FREE_BYTES);
  assert.equal(all.allottedBytes, 4 * FREE_BYTES + 5 * BLOCK_BYTES);
});

test('usageStats: no accounts gives zeros, not NaN', () => {
  for (const r of usageStats([])) {
    assert.equal(r.accounts, 0);
    assert.equal(r.avgUsedBytes, 0);
    assert.equal(r.usedShare, 0);
  }
});

test('percent', () => {
  assert.equal(percent(0), '0%');
  assert.equal(percent(0.004), '0.4%');
  assert.equal(percent(0.5), '50%');
});
