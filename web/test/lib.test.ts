import test from 'node:test';
import { showNewKey } from '../src/lib/new-key.ts';
import assert from 'node:assert/strict';
import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto';
import { isBucketName, newAccessKeyId, newInviteCode, newSecretAccessKey, newTenantId } from '../src/lib/ids.ts';
import { BLOCK_BYTES, FREE_BYTES, formatBytes, keyState, quotaBytes } from '../src/lib/quota.ts';
import { wrap } from '../src/lib/wrap.ts';

test('identifiers match the shapes the gateway accepts', () => {
  assert.match(newTenantId(), /^u_[a-z2-7]{16}$/);
  assert.match(newAccessKeyId(), /^[A-Z0-9]{12,32}$/);
  assert.match(newSecretAccessKey(), /^[A-Za-z0-9]{40}$/);
  assert.match(newInviteCode(), /^[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}$/);
  assert.notEqual(newSecretAccessKey(), newSecretAccessKey());
});

test('bucket names follow S3 rules', () => {
  for (const ok of ['database-backups', 'abc', 'a1-b2']) assert.ok(isBucketName(ok), ok);
  for (const bad of ['ab', 'Upper', '-lead', 'trail-', 'has_underscore', '../up', 'xn--punycode', 'x-s3alias', 'a'.repeat(64)]) assert.ok(!isBucketName(bad), bad);
});

test('quota: trial, then 250 GB per block', () => {
  assert.equal(quotaBytes(0), FREE_BYTES);
  assert.equal(quotaBytes(1), BLOCK_BYTES);
  assert.equal(quotaBytes(3), 3 * BLOCK_BYTES);
});

test('key state', () => {
  const key = { access: 'append' as const, readOnly: false, expiresAt: null, revokedAt: null };
  const owner = { tenant: 'u_aaaaaaaaaaaaaaaa', blocks: 0, usedBytes: 100 };
  const now = new Date('2026-12-15T00:00:00Z');
  assert.deepEqual(keyState(key, owner, now), { status: 'active', access: 'append', readOnly: false, tenant: owner.tenant, writable: true, remainingBytes: FREE_BYTES - 100 });
  assert.equal(keyState({ ...key, access: 'read' }, owner, now).readOnly, true);
  assert.equal(keyState({ ...key, readOnly: true }, owner, now).access, 'read', 'a read-only key from an older web app');
  assert.equal(keyState({ ...key, revokedAt: now }, owner, now).status, 'revoked');
  assert.equal(keyState({ ...key, expiresAt: new Date('2026-12-14T00:00:00Z') }, owner, now).status, 'expired');
  assert.equal(keyState({ ...key, expiresAt: new Date('2026-12-16T00:00:00Z') }, owner, now).status, 'active');
  assert.equal(keyState(key, { ...owner, tenant: null }, now).status, 'suspended');
  const full = keyState(key, { ...owner, usedBytes: FREE_BYTES + 5 }, now);
  assert.equal(full.writable, false);
  assert.equal(full.remainingBytes, 0);
  assert.equal(keyState(key, { ...owner, blocks: 1 }, now).remainingBytes, BLOCK_BYTES - 100);
});

test('formatBytes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(183_400_000_000), '183 GB');
  assert.equal(formatBytes(66_600_000_000), '66.6 GB');
  assert.equal(formatBytes(500_000_000), '500 MB');
  assert.equal(formatBytes(1_000_000_000), '1 GB');
  assert.equal(formatBytes(1_500_000_000_000), '1.5 TB');
});

test('wrap: only the gateway private key can read it back', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  process.env.HARBOR_GATEWAY_PUBLIC_KEY = Buffer.from(publicKey).toString('base64');
  const wrapped = wrap('s3cret');
  assert.ok(!wrapped.includes('s3cret'));
  const plain = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(wrapped, 'base64'));
  assert.equal(plain.toString(), 's3cret');
});

test('new key panel: hidden once dismissed or once the key is revoked', () => {
  const id = 'HBRAAAAAAAAAAAAAAAAA';
  assert.equal(showNewKey(id, { dismissed: null, seen: null, activeIds: [] }), true, 'shown before the list refreshes');
  assert.equal(showNewKey(id, { dismissed: null, seen: id, activeIds: [id, 'HBROTHER'] }), true);
  assert.equal(showNewKey(id, { dismissed: id, seen: id, activeIds: [id] }), false, 'dismissed');
  assert.equal(showNewKey(id, { dismissed: null, seen: id, activeIds: ['HBROTHER'] }), false, 'revoked');
});
