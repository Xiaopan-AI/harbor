import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, loadConfig } from '../src/config.mjs';
import { tokenEquals, unwrap, wrap } from '../src/crypto.mjs';
import { accessKeyId, createEdge, decide } from '../src/edge.mjs';
import { createActivity, createKeyCache } from '../src/keys.mjs';
import { rcloneEnv, serveArgs } from '../src/rclone.mjs';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const dir = mkdtempSync(join(tmpdir(), 'harbor-unit-'));
const keyFile = join(dir, 'key.pem');
writeFileSync(keyFile, privateKey);
const baseEnv = { HARBOR_WEB_URL: 'http://web:3000', HARBOR_INTERNAL_TOKEN: 'x'.repeat(40), HARBOR_GATEWAY_KEY_FILE: keyFile,
  HARBOR_PCLOUD_TOKEN: '{"access_token":"synthetic","token_type":"bearer"}' };
const active = (over = {}) => ({ status: 'active', readOnly: false, tenant: 'u_aaaaaaaaaaaaaaaa', writable: true, remainingBytes: 1000, ...over });
const request = (method, path, headers = {}) => ({ method, headers, url: new URL(path, 'http://edge.invalid') });
const ID = 'HBRAAAAAAAAAAAAAAAAA';

test('config: valid pcloud settings load and secrets never appear in errors', () => {
  const config = loadConfig(baseEnv);
  assert.equal(config.tenantBase, 'harbor_pcloud:Harbor');
  const { HARBOR_GATEWAY_KEY_FILE: _file, ...noFile } = baseEnv;
  assert.equal(loadConfig({ ...noFile, HARBOR_GATEWAY_KEY: privateKey }).privateKey, privateKey);
  assert.equal(loadConfig({ ...noFile, HARBOR_GATEWAY_KEY: Buffer.from(privateKey).toString('base64') }).privateKey, privateKey);
  assert.throws(() => loadConfig(noFile), ConfigError);
  assert.throws(() => loadConfig({ ...baseEnv, HARBOR_PCLOUD_TOKEN: 'not-json-SECRETVALUE' }), (e) => e instanceof ConfigError && !e.message.includes('SECRETVALUE'));
});

test('config: fails closed on unknown options, short token, bad root, missing key', () => {
  assert.throws(() => loadConfig({ ...baseEnv, HARBOR_TYPO: '1' }), ConfigError);
  assert.throws(() => loadConfig({ ...baseEnv, HARBOR_INTERNAL_TOKEN: 'short' }), ConfigError);
  assert.throws(() => loadConfig({ ...baseEnv, HARBOR_ROOT: '../escape' }), ConfigError);
  assert.throws(() => loadConfig({ ...baseEnv, HARBOR_GATEWAY_KEY_FILE: join(dir, 'missing.pem') }), ConfigError);
  assert.throws(() => loadConfig({ ...baseEnv, HARBOR_PCLOUD_HOSTNAME: 'evil.example' }), ConfigError);
});

test('rclone: ambient RCLONE_ and HARBOR_ variables are dropped; safe flags are fixed', () => {
  const config = loadConfig(baseEnv);
  const env = rcloneEnv(config, { PATH: '/bin', RCLONE_RC: 'true', HARBOR_INTERNAL_TOKEN: 'leak' });
  assert.equal(env.RCLONE_RC, undefined);
  assert.equal(env.HARBOR_INTERNAL_TOKEN, undefined);
  assert.equal(env.RCLONE_CONFIG_HARBOR_PCLOUD_TYPE, 'pcloud');
  const args = serveArgs(config);
  for (const flag of ['--rc=false', '--vfs-cache-mode=off', '--addr=127.0.0.1:8081']) assert.ok(args.includes(flag), flag);
});

test('crypto: wrap/unwrap round trip; token comparison', () => {
  assert.equal(unwrap(privateKey, wrap(publicKey, 'a secret')), 'a secret');
  assert.ok(tokenEquals('abc', 'abc'));
  assert.ok(!tokenEquals('abc', 'abd'));
});

test('edge: access key id from header and from presigned query', () => {
  const header = request('GET', '/', { authorization: `AWS4-HMAC-SHA256 Credential=${ID}/20261215/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=ab` });
  assert.equal(accessKeyId(header.headers, header.url), ID);
  const query = request('GET', `/b/k?X-Amz-Credential=${ID}%2F20261215%2Fus-east-1%2Fs3%2Faws4_request`);
  assert.equal(accessKeyId(query.headers, query.url), ID);
  assert.equal(accessKeyId({}, new URL('http://e/')), null);
  assert.equal(accessKeyId({ authorization: 'AWS4-HMAC-SHA256 Credential=../../etc/20261215/' }, new URL('http://e/')), null);
});

test('edge decisions', () => {
  const code = (...args) => decide(...args)?.code ?? null;
  assert.equal(code(request('GET', '/'), null, null), 'AccessDenied');
  assert.equal(code(request('GET', '/'), ID, null), 'InvalidAccessKeyId');
  assert.equal(code(request('GET', '/'), ID, active({ status: 'revoked' })), 'InvalidAccessKeyId');
  assert.equal(code(request('GET', '/b/k'), ID, active()), null);
  assert.equal(code(request('PUT', '/b/k', { 'content-length': '10' }), ID, active()), null);
  // read-only key
  assert.equal(code(request('GET', '/b/k'), ID, active({ readOnly: true })), null);
  for (const m of ['PUT', 'POST', 'DELETE']) assert.equal(code(request(m, '/b/k'), ID, active({ readOnly: true })), 'AccessDenied');
  // over quota or suspended: no new data, but reads and deletes still work
  const full = active({ writable: false });
  assert.equal(code(request('PUT', '/b/k'), ID, full), 'QuotaExceeded');
  assert.equal(code(request('POST', '/b/k?uploads'), ID, full), 'QuotaExceeded');
  assert.equal(code(request('GET', '/b/k'), ID, full), null);
  assert.equal(code(request('DELETE', '/b/k'), ID, full), null);
  assert.equal(code(request('POST', '/b?delete'), ID, full), null);
  // size pre-check, including uploads already in progress and aws-chunked bodies
  assert.equal(code(request('PUT', '/b/k', { 'content-length': '1001' }), ID, active()), 'QuotaExceeded');
  assert.equal(code(request('PUT', '/b/k', { 'content-length': '600' }), ID, active(), 500), 'QuotaExceeded');
  assert.equal(code(request('PUT', '/b/k', { 'content-length': '10', 'x-amz-decoded-content-length': '5000' }), ID, active()), 'QuotaExceeded');
  // presigned lifetime
  assert.equal(code(request('GET', '/b/k?X-Amz-Expires=604800'), ID, active()), null);
  assert.equal(code(request('GET', '/b/k?X-Amz-Expires=604801'), ID, active()), 'AuthorizationQueryParametersError');
  assert.equal(code(request('GET', '/b/k?X-Amz-Expires=abc'), ID, active()), 'AuthorizationQueryParametersError');
});

test('key cache: caches, strips wrapped secrets, invalidates, fails on web errors', async () => {
  let calls = 0, status = 200;
  const fetchImpl = async () => { calls++; return { status, json: async () => ({ ...active(), wrappedSecret: 'never-cache-me' }) }; };
  const keys = createKeyCache({ webUrl: 'http://web', token: 't', fetchImpl });
  const state = await keys.get(ID);
  assert.equal(state.wrappedSecret, undefined);
  await keys.get(ID);
  assert.equal(calls, 1);
  keys.invalidate({ tenant: 'u_aaaaaaaaaaaaaaaa' });
  await keys.get(ID);
  assert.equal(calls, 2);
  keys.invalidate({ accessKeyId: ID });
  status = 404; assert.equal(await keys.get(ID), null);
  keys.invalidate({ accessKeyId: ID });
  status = 500; await assert.rejects(keys.get(ID));
});

test('activity: batches, and keeps the batch when the web app is down', async () => {
  const sent = []; let ok = false;
  const fetchImpl = async (_url, init) => { if (ok) sent.push(JSON.parse(init.body)); return { ok }; };
  const activity = createActivity({ webUrl: 'http://web', token: 't', intervalMs: 3_600_000, fetchImpl });
  activity.used(ID); activity.wrote('u_aaaaaaaaaaaaaaaa');
  await activity.flush();
  assert.equal(sent.length, 0);
  ok = true; await activity.stop();
  assert.deepEqual(sent[0].tenants, ['u_aaaaaaaaaaaaaaaa']);
  assert.ok(sent[0].keys[ID]);
});

// Edge against a fake upstream, to exercise proxying without rclone.
async function edgeWith(upstreamHandler, state = active()) {
  const upstream = http.createServer(upstreamHandler);
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const marks = { used: [], wrote: [] };
  const edge = createEdge({ keys: { get: async () => state }, activity: { used: (k) => marks.used.push(k), wrote: (t) => marks.wrote.push(t) },
    upstreamPort: upstream.address().port, tempDir: dir });
  await new Promise((r) => edge.listen(0, '127.0.0.1', r));
  const auth = { authorization: `AWS4-HMAC-SHA256 Credential=${ID}/20261215/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=ab` };
  return { url: `http://127.0.0.1:${edge.address().port}`, auth, marks, close: () => { edge.close(); upstream.close(); edge.closeAllConnections(); upstream.closeAllConnections(); } };
}

test('edge: forwards allowed requests unchanged and records activity', async () => {
  let seen;
  const e = await edgeWith((req, res) => { seen = req; let n = 0; req.on('data', (c) => { n += c.length; }); req.on('end', () => res.end(`got ${n}`)); });
  const response = await fetch(`${e.url}/b/k?x=1`, { method: 'PUT', body: 'hello', headers: { ...e.auth, 'x-amz-date': 'd' } });
  assert.equal(await response.text(), 'got 5');
  assert.equal(seen.url, '/b/k?x=1');
  assert.equal(seen.headers.authorization, e.auth.authorization);
  assert.equal(seen.headers.host, new URL(e.url).host); // Host is signed: it must reach rclone as sent
  assert.deepEqual(e.marks.wrote, ['u_aaaaaaaaaaaaaaaa']);
  e.close();
});

test('edge: refusals never reach the upstream', async () => {
  let hits = 0;
  const e = await edgeWith((_req, res) => { hits++; res.end(); }, active({ readOnly: true }));
  const denied = await fetch(`${e.url}/b/k`, { method: 'PUT', body: 'x', headers: e.auth });
  assert.equal(denied.status, 403);
  assert.match(await denied.text(), /<Code>AccessDenied<\/Code>/);
  assert.equal((await fetch(`${e.url}/b/k`)).status, 403);
  assert.equal(hits, 0);
  e.close();
});

test('edge: a retried CompleteMultipartUpload waits for the first and gets the same answer', async () => {
  let hits = 0, release;
  const gate = new Promise((r) => { release = r; });
  const e = await edgeWith(async (req, res) => { hits++; req.resume(); await gate; res.writeHead(200, { etag: '"abc"' }); res.end('<CompleteMultipartUploadResult/>'); });
  const complete = () => fetch(`${e.url}/b/big?uploadId=u1`, { method: 'POST', body: '<x/>', headers: e.auth });
  const first = complete();
  await new Promise((r) => setTimeout(r, 100));
  let retryDone = false;
  const retry = complete().then((r) => { retryDone = true; return r; });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(retryDone, false, 'retry must not be answered while the first call is still running');
  release();
  const [a, b] = await Promise.all([first, retry]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.equal(b.headers.get('etag'), '"abc"');
  assert.equal(await b.text(), '<CompleteMultipartUploadResult/>');
  assert.equal(hits, 1, 'the backend must see one complete call');
  e.close();
});
