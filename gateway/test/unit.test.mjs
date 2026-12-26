import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, loadConfig } from '../src/config.mjs';
import { tokenEquals, unwrap, wrap } from '../src/crypto.mjs';
import { accessKeyId, bodyCap, createEdge, decide, declaredLength, hideDotBuckets, mayReplace, samePath, softDeletes, storesObject, target } from '../src/edge.mjs';
import { accessOf, createActivity, createKeyCache, createLedger, createSignatureCheck } from '../src/keys.mjs';
import { verifySigV4 } from '../src/sigv4.mjs';
import { createStorage, deleteResult, parseDeleteRequest, payloadMatches, stamp, stampTime, STAMP } from '../src/trash.mjs';
import { setImmediate as tick } from 'node:timers/promises';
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
  // As rclone reads it: spaces removed, and the header alone when there is one, never the query.
  const other = 'HBRAOTHERAAAAAAAAAAA';
  assert.equal(accessKeyId({ authorization: `AWS4-HMAC-SHA256 Credential=${ID} /20261215/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=ab` }, query.url), ID);
  assert.equal(accessKeyId({ authorization: 'AWS4-HMAC-SHA256 Signature=ab' }, new URL(`http://e/b/k?X-Amz-Credential=${other}%2F20261215%2Fus-east-1%2Fs3%2Faws4_request`)), null);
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
  // append-only key: reads and new objects, never deletes; aborting an unfinished upload is fine
  const append = active({ access: 'append' });
  assert.equal(code(request('GET', '/b/k'), ID, append), null);
  assert.equal(code(request('PUT', '/b/k', { 'content-length': '10' }), ID, append), null);
  assert.equal(code(request('POST', '/b/k?uploads'), ID, append), null);
  assert.equal(code(request('DELETE', '/b/k?uploadId=u'), ID, append), null);
  for (const r of [request('DELETE', '/b/k'), request('DELETE', '/b'), request('POST', '/b?delete'),
    request('DELETE', '/b/k?uploadId='), request('DELETE', '/b/k?uploadId=u&tagging')]) assert.equal(code(r, ID, append), 'AccessDenied', r.url.href);
  assert.equal(code(request('PUT', '/b/k'), ID, active({ access: 'read' })), 'AccessDenied');
  assert.equal(code(request('DELETE', '/b/k'), ID, active({ access: 'write' })), null);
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
  assert.equal(code(request('POST', '/b/k?uploads'), ID, active(), 1000), 'QuotaExceeded');
  // a browser form upload stores data from a POST body that is never counted
  assert.equal(code(request('POST', '/b', { 'content-type': 'multipart/form-data; boundary=x', 'content-length': '10000' }), ID, active()), 'NotImplemented');
  assert.equal(code(request('POST', '/b?delete'), ID, active(), 1000), null);
  // parts were already counted, so completing must still be allowed when they used the last byte
  assert.equal(code(request('POST', '/b/k?uploadId=u1'), ID, active(), 1000), null);
  assert.equal(code(request('PUT', '/b/k?uploadId=u1&partNumber=2', { 'content-length': '1' }), ID, active(), 1000), 'QuotaExceeded');
  assert.equal(code(request('POST', '/b/k?uploadId=u1'), ID, active({ writable: false }), 0), 'QuotaExceeded');
  assert.equal(code(request('PUT', '/b/k', { 'transfer-encoding': 'chunked', 'x-amz-decoded-content-length': '5000' }), ID, active()), 'QuotaExceeded');
  // a body of unknown size cannot be checked against the quota
  assert.equal(code(request('PUT', '/b/k', { 'transfer-encoding': 'chunked' }), ID, active()), 'MissingContentLength');
  assert.equal(code(request('PUT', '/b/k', { 'content-length': 'abc' }), ID, active()), 'MissingContentLength');
  assert.equal(declaredLength({}), 0); // no body at all, e.g. creating a bucket
  assert.equal(declaredLength({ 'content-length': '7', 'x-amz-decoded-content-length': '5' }), 7);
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

test('activity: an upload that worked and then one refused both reach the web app, in that order', async () => {
  const sent = []; let ok = false;
  const fetchImpl = async (_url, init) => { if (ok) sent.push(JSON.parse(init.body)); return { ok }; };
  const activity = createActivity({ webUrl: 'http://web', token: 't', intervalMs: 3_600_000, fetchImpl });
  const A = 'u_aaaaaaaaaaaaaaaa', B = 'u_bbbbbbbbbbbbbbbb', C = 'u_cccccccccccccccc';
  activity.stored(A); activity.full(A); // worked, then refused: re-arm, then email
  activity.full(B); activity.stored(B); // refused, then worked: nothing to email
  activity.full(C);
  await activity.flush();               // web app down: all of it is kept
  activity.stored(C);                   // C worked since the failed batch: its refusal is out of date
  ok = true; await activity.stop();
  assert.deepEqual(sent[0].stored.sort(), [A, B, C]);
  assert.deepEqual(sent[0].full, [A]);
});

// Edge against a fake upstream, to exercise proxying without rclone.
async function edgeWith(upstreamHandler, state = active(), options = {}) {
  const upstream = http.createServer(upstreamHandler);
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  const marks = { used: [], wrote: [], full: [], stored: [] };
  const keys = createKeyCache({ webUrl: 'http://web', token: 't', fetchImpl: async (url) => ({ status: 200, json: async () => ({ ...(typeof state === 'function' ? state(url) : state) }) }) });
  const edge = createEdge({ keys, storage: fakeStorage(), ...options, activity: { used: (k) => marks.used.push(k), wrote: (t) => marks.wrote.push(t), full: (t) => marks.full.push(t), stored: (t) => marks.stored.push(t) },
    upstreamPort: upstream.address().port, tempDir: dir });
  await new Promise((r) => edge.listen(0, '127.0.0.1', r));
  const authFor = (id) => ({ authorization: `AWS4-HMAC-SHA256 Credential=${id}/20261215/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=ab`, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' });
  const auth = authFor(ID);
  return { keys, authFor, port: edge.address().port, url: `http://127.0.0.1:${edge.address().port}`, auth, marks, close: () => { edge.close(); upstream.close(); edge.closeAllConnections(); upstream.closeAllConnections(); } };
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

test('decide: only a refusal for lack of space is marked full', () => {
  const flag = (...args) => decide(...args)?.full ?? false;
  assert.equal(flag(request('PUT', '/b/k', { 'content-length': '1001' }), ID, active()), true);
  assert.equal(flag(request('PUT', '/b/k', { 'content-length': '1' }), ID, active({ writable: false, remainingBytes: 0 })), true);
  assert.equal(flag(request('POST', '/b/k?uploads'), ID, active(), 1000), true);
  // suspended or unpaid with space left: refused, but the account is not full
  assert.equal(flag(request('PUT', '/b/k', { 'content-length': '1' }), ID, active({ writable: false })), false);
  assert.equal(flag(request('PUT', '/b/k'), ID, active({ readOnly: true })), false);
});

test('edge: reports a tenant full on a refused upload and stored on a successful one', async () => {
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end()); }, active({ remainingBytes: 10 }), { signedByHolder: async () => true });
  assert.equal((await fetch(`${e.url}/b/big`, { method: 'PUT', body: 'x'.repeat(20), headers: e.auth })).status, 403);
  await tick();
  assert.deepEqual(e.marks.full, ['u_aaaaaaaaaaaaaaaa']);
  assert.equal((await fetch(`${e.url}/b/small`, { method: 'PUT', body: 'x', headers: e.auth })).status, 200);
  assert.equal((await fetch(`${e.url}/b/small`, { method: 'DELETE', headers: e.auth })).status, 204);
  assert.equal((await fetch(`${e.url}/b?delete`, { method: 'POST', body: '<Delete><Object><Key>a</Key></Object></Delete>', headers: e.auth })).status, 200);
  assert.equal((await fetch(`${e.url}/b/?delete`, { method: 'POST', body: '<Delete><Object><Key>a</Key></Object></Delete>', headers: e.auth })).status, 200);
  assert.equal((await fetch(`${e.url}/b/k?uploads`, { method: 'POST', headers: e.auth })).status, 200);
  assert.deepEqual(e.marks.stored, ['u_aaaaaaaaaaaaaaaa'], 'deletes and starting a multipart upload are not uploads');
  e.close();
});

test('edge: a refusal not signed by the key holder is not reported full', async () => {
  const seen = [];
  const e = await edgeWith(() => assert.fail('a refused upload must not reach rclone'), active({ remainingBytes: 10 }),
    { signedByHolder: async (id, request) => { seen.push([id, request.method, request.rawUrl]); return false; } });
  assert.equal((await fetch(`${e.url}/b/big?x=1`, { method: 'PUT', body: 'x'.repeat(20), headers: e.auth })).status, 403);
  await tick();
  assert.deepEqual(seen, [[ID, 'PUT', '/b/big?x=1']]);
  assert.deepEqual(e.marks.full, []);
  e.close();
});

test('edge: a refusal confirmed after a later upload worked is not reported full', async () => {
  let release;
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end()); }, active({ remainingBytes: 10 }),
    { signedByHolder: () => new Promise((r) => { release = r; }) });
  assert.equal((await fetch(`${e.url}/b/big`, { method: 'PUT', body: 'x'.repeat(20), headers: e.auth })).status, 403);
  assert.equal((await fetch(`${e.url}/b/small`, { method: 'PUT', body: 'x', headers: e.auth })).status, 200);
  release(true);
  await tick();
  assert.deepEqual(e.marks.stored, ['u_aaaaaaaaaaaaaaaa']);
  assert.deepEqual(e.marks.full, []);
  e.close();
});

const AWS_SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', AWS_NOW = Date.UTC(2013, 4, 24, 0, 1);
const awsGet = (over = {}) => ({ method: 'GET', rawUrl: '/test.txt', headers: {
  host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-date': '20130524T000000Z',
  'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  authorization: 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41', ...over } });

test('verifySigV4: accepts AWS\'s published examples', () => {
  assert.equal(verifySigV4(awsGet(), AWS_SECRET, AWS_NOW), true);
  assert.equal(verifySigV4({ method: 'PUT', rawUrl: '/test$file.text', headers: {
    host: 'examplebucket.s3.amazonaws.com', date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY',
    'x-amz-content-sha256': '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072', 'x-amz-date': '20130524T000000Z',
    authorization: 'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=date;host;x-amz-content-sha256;x-amz-date;x-amz-storage-class,Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd' } }, AWS_SECRET, AWS_NOW), true);
  assert.equal(verifySigV4({ method: 'GET', headers: { host: 'examplebucket.s3.amazonaws.com' },
    rawUrl: '/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404' }, AWS_SECRET, AWS_NOW), true);
});

test('verifySigV4: refuses a wrong secret, a changed request, a forged or stale signature', () => {
  assert.equal(verifySigV4(awsGet(), 'not-the-secret', AWS_NOW), false);
  assert.equal(verifySigV4({ ...awsGet(), rawUrl: '/other.txt' }, AWS_SECRET, AWS_NOW), false);
  assert.equal(verifySigV4(awsGet({ range: 'bytes=0-99' }), AWS_SECRET, AWS_NOW), false);
  assert.equal(verifySigV4(awsGet({ authorization: `AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=${'a'.repeat(64)}` }), AWS_SECRET, AWS_NOW), false);
  assert.equal(verifySigV4(awsGet({ authorization: undefined }), AWS_SECRET, AWS_NOW), false);
  assert.equal(verifySigV4(awsGet(), AWS_SECRET, AWS_NOW + 20 * 60 * 1000), false, 'more than 15 minutes old');
});

test('signature check: fetches the secret, and checks a key at most once per gap', async () => {
  let t = AWS_NOW, lookups = 0;
  const check = createSignatureCheck({ webUrl: 'http://web', token: 't', privateKey, now: () => t,
    fetchImpl: async () => { lookups++; return { status: 200, json: async () => ({ wrappedSecret: wrap(publicKey, AWS_SECRET) }) }; } });
  assert.equal(await check('AKIAIOSFODNN7EXAMPLE', awsGet()), true);
  assert.equal(await check('AKIAIOSFODNN7EXAMPLE', awsGet()), false, 'checked again too soon');
  t += 10_000;
  assert.equal(await check('AKIAIOSFODNN7EXAMPLE', awsGet()), true);
  assert.equal(lookups, 2);
});

test('edge: a multipart completion that fails inside a 200 is not an upload that worked', async () => {
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end('<Error><Code>InvalidPart</Code></Error>')); });
  assert.equal((await fetch(`${e.url}/b/big?uploadId=u9`, { method: 'POST', body: '<x/>', headers: e.auth })).status, 200);
  assert.deepEqual(e.marks.stored, []);
  e.close();
});

test('accessOf: web apps that send only readOnly keep their old meaning', () => {
  assert.equal(accessOf({ readOnly: true }), 'read');
  assert.equal(accessOf({ readOnly: false }), 'write');
  assert.equal(accessOf({ access: 'append', readOnly: false }), 'append');
});

test('mayReplace: whole-object writes and multipart start and completion, not parts or buckets', () => {
  const u = (path) => new URL(`http://x${path}`);
  assert.equal(mayReplace('PUT', u('/b/k')), true);
  assert.equal(mayReplace('POST', u('/b/k?uploads')), true);
  assert.equal(mayReplace('POST', u('/b/k?uploadId=u')), true);
  assert.equal(mayReplace('PUT', u('/b/k?partNumber=1&uploadId=u')), false);
  assert.equal(mayReplace('PUT', u('/b')), false);
  assert.equal(mayReplace('GET', u('/b/k')), false);
});

test('trash: deletion folder names sort by time and parse back', () => {
  const t = Date.UTC(2026, 11, 25, 12, 0, 0, 123);
  const name = stamp(t);
  assert.match(name, STAMP);
  assert.equal(stampTime(name), t);
  assert.ok(stamp(t) < stamp(t + 1) || stamp(t).slice(0, 19) < stamp(t + 1).slice(0, 19));
  assert.ok(Number.isNaN(stampTime('backups')));
});

test('trash: DeleteObjects bodies are read and answered as S3 does', () => {
  const xml = '<?xml version="1.0"?><Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet>'
    + '<Object><Key>db/a&amp;b.sql</Key></Object><Object><Key>x&#47;y</Key><VersionId>v</VersionId></Object></Delete>';
  assert.deepEqual(parseDeleteRequest(xml), { keys: ['db/a&b.sql', 'x/y'], quiet: true, conditional: false });
  assert.equal(parseDeleteRequest('<Delete><Object><Key>k</Key><ETag>"e"</ETag></Object></Delete>').conditional, true);
  assert.match(deleteResult(['a<b'], false), /<Deleted><Key>a&#60;b<\/Key><\/Deleted>/);
  assert.doesNotMatch(deleteResult(['a'], true), /<Deleted>/);
  assert.equal(parseDeleteRequest('<Delete></Delete>'), null);
  assert.deepEqual(parseDeleteRequest('<Delete><!-- <Object><Key>victim</Key></Object> --><Object><Key>requested</Key></Object></Delete>').keys, ['requested'], 'not what a comment holds');
  assert.deepEqual(parseDeleteRequest('<Delete><Object><Key><![CDATA[a&amp;<b>]]></Key></Object></Delete>').keys, ['a&amp;<b>'], 'CDATA is text');
  assert.deepEqual(parseDeleteRequest('<Delete><Object><Key>k</Key></Object><![CDATA[<Object><Key>victim</Key></Object>]]></Delete>').keys, ['k']);
  assert.deepEqual(parseDeleteRequest('<?xml version="1.0" encoding="UTF-8"?>\n<Delete><Object><Key>k</Key></Object></Delete>').keys, ['k']);
  assert.equal(parseDeleteRequest('<!DOCTYPE x [<!ENTITY e "victim">]><Delete><Object><Key>&e;</Key></Object></Delete>'), null);
  assert.equal(parseDeleteRequest('<Delete><!-- <Object><Key>victim</Key></Object></Delete>'), null, 'an unterminated comment');
  assert.equal(parseDeleteRequest('<Delete><Object><Key>a</Key><Key>b</Key></Object></Delete>'), null);
  assert.equal(parseDeleteRequest('<Delete><Object><VersionId>v</VersionId></Object><Object><Key>b</Key></Object></Delete>'), null, 'an Object without a Key');
  assert.equal(parseDeleteRequest('<Other/>'), null);
  const body = Buffer.from(xml);
  const hash = (b) => import('node:crypto').then(({ createHash }) => createHash('sha256').update(b).digest('hex'));
  return hash(body).then((h) => {
    assert.equal(payloadMatches({ 'x-amz-content-sha256': h }, body), true);
    assert.equal(payloadMatches({ 'x-amz-content-sha256': h }, Buffer.from(xml.replace('a&amp;b', 'other'))), false, 'a swapped body');
    assert.equal(payloadMatches({ 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' }, body), true);
    assert.equal(payloadMatches({}, body), false);
    assert.equal(payloadMatches({}, body, true), true, 'a presigned URL without the header is unsigned-payload');
    assert.equal(payloadMatches({ 'x-amz-content-sha256': '0'.repeat(64) }, body, true), false, 'but a hash it does sign must match');
  });
});

test('edge: the trash is neither listed nor reachable over S3', async () => {
  let hits = 0;
  const list = '<ListAllMyBucketsResult><Buckets><Bucket><Name>.trash</Name><CreationDate>x</CreationDate></Bucket>'
    + '<Bucket><Name>backups</Name><CreationDate>x</CreationDate></Bucket></Buckets></ListAllMyBucketsResult>';
  const e = await edgeWith((req, res) => { hits++; res.writeHead(200); res.write(list.slice(0, 40)); res.end(list.slice(40)); }, active()); // chunked
  const listed = await (await fetch(`${e.url}/`, { headers: e.auth })).text();
  assert.match(listed, /<Name>backups<\/Name>/);
  assert.doesNotMatch(listed, /\.trash/);
  for (const path of ['/.trash', '/.trash/20261225T000000000Z-abcd/b/k', '/%2Etrash/x']) {
    assert.equal((await fetch(`${e.url}${path}`, { headers: e.auth })).status, 404, path);
  }
  assert.equal((await fetch(`${e.url}/.trash/x`, { method: 'DELETE', headers: e.auth })).status, 404);
  assert.equal(hits, 1);
  assert.equal(hideDotBuckets('<Bucket><Name>a</Name></Bucket>'), '<Bucket><Name>a</Name></Bucket>');
  e.close();
});

test('samePath: only spellings rclone reads the same way pass', () => {
  const ok = (raw) => samePath(raw, new URL(raw, 'http://edge.invalid'));
  for (const raw of ['/', '/b', '/b/k', '/b/a%20b.sql?x-id=PutObject', '/b/k%C3%A9', '/b/k?prefix=a%2Fb']) assert.equal(ok(raw), true, raw);
  for (const raw of ['/%2f.trash', '/%2F.trash/x', '//.trash', '/b/x/../y', '/b/./k', '/b/%2e%2e/k', '/b/%E0%A4%A', '/backups%2Ffile', '/b/a%2fb']) assert.equal(ok(raw), false, raw);
});

test('edge: alternate spellings of the trash are refused before rclone', async () => {
  let hits = 0;
  const e = await edgeWith((_req, res) => { hits++; res.end(); }, active());
  for (const path of ['/%2f.trash?list-type=2', '/%2F.trash/20261225T000000000Z-abcd/b/k']) {
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: e.port, path, headers: e.auth }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject); req.end();
    });
    assert.equal(status, 400, path);
  }
  assert.equal(hits, 0);
  e.close();
});

test('target and softDeletes', () => {
  const u = (path) => new URL(`http://x${path}`);
  assert.deepEqual(target(u('/b/db/a%20b.sql')), { bucket: 'b', key: 'db/a b.sql' });
  assert.deepEqual(target(u('/b')), { bucket: 'b', key: null });
  assert.deepEqual(target(u('/b/')), { bucket: 'b', key: null });
  assert.equal(target(u('/b/%E0%A4%A')), null);
  assert.equal(softDeletes('DELETE', u('/b/k')), true);
  assert.equal(softDeletes('POST', u('/b?delete')), true);
  assert.equal(softDeletes('DELETE', u('/b/k?uploadId=u')), false, 'aborting an upload');
  assert.equal(softDeletes('DELETE', u('/b/k?tagging')), false, 'removing only its tags');
  assert.equal(softDeletes('DELETE', u('/b/k?versionId=v')), false);
  assert.equal(softDeletes('DELETE', u('/b/k?versionId=')), true, 'rclone deletes the object for an empty versionId');
  assert.equal(softDeletes('DELETE', u('/b/k?versionId=null')), true);
  assert.equal(softDeletes('DELETE', u('/b/k?uploadId=')), true, 'and for an empty uploadId');
  assert.equal(softDeletes('DELETE', u('/b/k?acl')), false, 'rclone refuses it');
  assert.equal(softDeletes('POST', u('/b/k?delete')), false, 'batch delete is a bucket request');
  assert.equal(softDeletes('DELETE', u('/b/k?x-id=DeleteObject')), true, 'what AWS SDK v3 sends');
  assert.equal(softDeletes('DELETE', u('/b/k?anything')), true, 'rclone deletes the object for any other query');
  assert.equal(softDeletes('DELETE', u('/b')), false, 'deleting an empty bucket');
});

// A stand-in for trash.mjs's storage: `objects` is what exists; every call is recorded.
function fakeStorage({ objects = [], signed = true, gate } = {}) {
  const calls = [];
  return { calls, objects: new Set(objects),
    async open(id, request, body) { calls.push(['open', id, request.method, body?.toString()]); if (gate) await gate; return signed ? { env: true } : null; },
    async exists(_env, bucket, key) { calls.push(['exists', `${bucket}/${key}`]); return this.objects.has(`${bucket}/${key}`); },
    async toTrash(_env, bucket, keys) { calls.push(['toTrash', bucket, keys]); for (const k of keys) this.objects.delete(`${bucket}/${k}`); } };
}

test('edge: a read-and-write key\'s deletes go to the trash and are answered without rclone', async () => {
  let hits = 0;
  const storage = fakeStorage({ objects: ['b/k', 'b/a', 'b/c'] });
  const e = await edgeWith((_req, res) => { hits++; res.end(); }, active(), { storage });
  assert.equal((await fetch(`${e.url}/b/k`, { method: 'DELETE', headers: e.auth })).status, 204);
  const body = '<Delete><Object><Key>a</Key></Object><Object><Key>c</Key></Object></Delete>';
  const many = await fetch(`${e.url}/b?delete`, { method: 'POST', body, headers: e.auth });
  assert.equal(many.status, 200);
  assert.match(await many.text(), /<Deleted><Key>a<\/Key><\/Deleted><Deleted><Key>c<\/Key><\/Deleted>/);
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'toTrash'), [['toTrash', 'b', ['k']], ['toTrash', 'b', ['a', 'c']]]);
  const swapped = await fetch(`${e.url}/b?delete`, { method: 'POST', body, headers: { ...e.auth, 'x-amz-content-sha256': '0'.repeat(64) } });
  assert.equal(swapped.status, 400, 'a body that is not the signed one');
  assert.equal(hits, 0);
  assert.deepEqual(e.marks.wrote, ['u_aaaaaaaaaaaaaaaa', 'u_aaaaaaaaaaaaaaaa']);
  assert.equal((await fetch(`${e.url}/b/k?uploadId=u`, { method: 'DELETE', headers: e.auth })).status, 200, 'aborting an upload goes to rclone');
  assert.equal(hits, 1);
  e.close();
});

test('edge: an upload over an object trashes the old version first; a new name is not touched', async () => {
  const storage = fakeStorage({ objects: ['b/old'] });
  let order = [];
  const e = await edgeWith((req, res) => { order.push(`upstream ${req.url}`); req.resume(); req.on('end', () => res.end()); }, active({ remainingBytes: 1e6 }), { storage });
  assert.equal((await fetch(`${e.url}/b/old`, { method: 'PUT', body: 'x', headers: e.auth })).status, 200);
  assert.equal((await fetch(`${e.url}/b/new`, { method: 'PUT', body: 'x', headers: e.auth })).status, 200);
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'toTrash'), [['toTrash', 'b', ['old']]]);
  assert.ok(e.marks.wrote.length >= 1, 'the trash move alone marks usage for measuring');
  assert.equal((await fetch(`${e.url}/b/p?partNumber=1&uploadId=u`, { method: 'PUT', body: 'x', headers: e.auth })).status, 200);
  assert.equal(storage.calls.filter((c) => c[0] === 'exists').length, 2, 'parts are not checked');
  assert.deepEqual(order, ['upstream /b/old', 'upstream /b/new', 'upstream /b/p?partNumber=1&uploadId=u']);
  storage.objects.add('b/old');
  assert.equal((await fetch(`${e.url}/b/old?uploadId=u2&uploads`, { method: 'POST', body: '<x/>', headers: e.auth })).status, 200);
  assert.deepEqual(storage.calls.filter((c) => c[0] === 'toTrash').at(-1), ['toTrash', 'b', ['old']], 'a completion that also names ?uploads is still a completion');
  e.close();
});

test('edge: unsigned or failing storage operations are refused, and nothing is forwarded', async () => {
  let hits = 0;
  const e = await edgeWith((_req, res) => { hits++; res.end(); }, active(), { storage: fakeStorage({ signed: false }) });
  assert.match(await (await fetch(`${e.url}/b/k`, { method: 'DELETE', headers: e.auth })).text(), /SignatureDoesNotMatch/);
  e.close();
  const cStorage = fakeStorage({ objects: ['b/k'] });
  const c = await edgeWith((_req, res) => { hits++; res.end(); }, active(), { storage: cStorage });
  assert.equal((await fetch(`${c.url}/b/k`, { method: 'DELETE', headers: { ...c.auth, 'if-match': '"stale"' } })).status, 501, 'a conditional delete');
  assert.equal((await fetch(`${c.url}/b?delete`, { method: 'POST', body: '<Delete><Object><Key>k</Key><ETag>"stale"</ETag></Object></Delete>', headers: c.auth })).status, 501);
  assert.equal(cStorage.calls.some((x) => x[0] === 'toTrash'), false, 'nothing is moved');
  c.close();
  const halfway = { ...fakeStorage(), async toTrash() { throw new Error('rclone exited 1 after moving some'); } };
  const h = await edgeWith((_req, res) => { hits++; res.end(); }, active(), { storage: halfway });
  assert.equal((await fetch(`${h.url}/b?delete`, { method: 'POST', body: '<Delete><Object><Key>a</Key></Object><Object><Key>b</Key></Object></Delete>', headers: h.auth })).status, 503);
  assert.deepEqual(h.marks.wrote, ['u_aaaaaaaaaaaaaaaa'], 'a failed batch move still marks usage');
  h.close();
  const broken = { ...fakeStorage(), async open() { throw new Error('web down'); } };
  const f = await edgeWith((_req, res) => { hits++; res.end(); }, active(), { storage: broken });
  assert.equal((await fetch(`${f.url}/b/k`, { method: 'PUT', body: 'x', headers: f.auth })).status, 503);
  assert.equal((await fetch(`${f.url}/b?delete`, { method: 'POST', body: 'not xml', headers: f.auth })).status, 503, 'the signature is checked first');
  const gStorage = fakeStorage();
  const g = await edgeWith((_req, res) => { hits++; res.end(); }, active(), { storage: gStorage });
  assert.equal((await fetch(`${g.url}/b?delete`, { method: 'POST', body: '<Delete><Object><Key>a/../../c</Key></Object></Delete>', headers: g.auth })).status, 400, 'a ".." segment');
  assert.equal((await fetch(`${g.url}/b?delete`, { method: 'POST', body: '<Delete><Object><Key>x//y</Key></Object></Delete>', headers: g.auth })).status, 400);
  assert.equal((await fetch(`${g.url}/b?delete`, { method: 'POST', body: 'not xml', headers: g.auth })).status, 400);
  const split = await fetch(`${g.url}/b?delete`, { method: 'POST', body: '<Delete><Object><Key>a&#10;b</Key></Object><Object><Key>c</Key></Object></Delete>', headers: g.auth });
  assert.equal(split.status, 400, 'a line break inside a key');
  assert.equal(gStorage.calls.some((c) => c[0] === 'toTrash'), false, 'nothing is moved');
  g.close();
  assert.equal(hits, 0);
  f.close();
});

test('edge: an overwrite refused after its old version was trashed still marks usage', async () => {
  const storage = fakeStorage({ objects: ['b/old'] });
  const e = await edgeWith((req, res) => { req.resume(); res.writeHead(500); res.end(); }, active({ remainingBytes: 1e6 }), { storage });
  assert.equal((await fetch(`${e.url}/b/old`, { method: 'PUT', body: 'x', headers: e.auth })).status, 500);
  assert.deepEqual(e.marks.wrote, ['u_aaaaaaaaaaaaaaaa']);
  e.close();
});

test('edge: an append-only key cannot replace an object', async () => {
  let hits = 0;
  const storage = fakeStorage({ objects: ['b/k'] });
  const e = await edgeWith((req, res) => { hits++; req.resume(); req.on('end', () => res.end()); }, active({ access: 'append' }), { storage });
  const denied = await fetch(`${e.url}/b/k`, { method: 'PUT', body: 'x', headers: e.auth });
  assert.equal(denied.status, 403);
  assert.match(await denied.text(), /not replace/);
  assert.equal((await fetch(`${e.url}/b/k?uploads`, { method: 'POST', headers: e.auth })).status, 403, 'nor by starting a multipart upload');
  for (const q of ['partNumber=1', 'foo=1']) {
    assert.equal((await fetch(`${e.url}/b/k?${q}`, { method: 'PUT', body: 'x', headers: e.auth })).status, 403, `nor with ?${q}, which rclone stores as the object`);
  }
  const encoded = await new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: e.port, method: 'PUT', path: '/b%2Fk', headers: { ...e.auth, 'content-length': 1 } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject); req.end('x');
  });
  assert.equal(encoded, 400, 'nor through an encoded bucket separator');
  assert.equal((await fetch(`${e.url}/b/fresh`, { method: 'PUT', body: 'x', headers: e.auth })).status, 200);
  assert.equal(storage.calls.filter((c) => c[0] === 'toTrash').length, 0);
  assert.equal(hits, 1);
  e.close();
});

test('edge: one object is written by one request at a time, across keys; the lock goes with the answer', async () => {
  let upstreamRelease;
  const upstreamGate = new Promise((r) => { upstreamRelease = r; });
  const storage = fakeStorage();
  const e = await edgeWith(async (req, res) => { req.resume(); await upstreamGate; res.end(); }, active({ remainingBytes: 1e6 }), { storage });
  const first = fetch(`${e.url}/b/k`, { method: 'PUT', body: 'x', headers: e.auth });
  while (!storage.calls.some((c) => c[0] === 'exists')) await tick();
  const other = await fetch(`${e.url}/b/k`, { method: 'PUT', body: 'y', headers: e.authFor('HBRBBBBBBBBBBBBBBBBB') });
  assert.equal(other.status, 503, 'another key writing the same object meanwhile');
  assert.equal((await fetch(`${e.url}/b/k`, { method: 'DELETE', headers: e.auth })).status, 503, 'nor deleting it');
  upstreamRelease();
  assert.equal((await first).status, 200);
  assert.equal((await fetch(`${e.url}/b/k`, { method: 'PUT', body: 'y', headers: e.auth })).status, 200, 'free again once answered');
  e.close();
});

test('edge: a completion that outlives its client keeps the object locked until it finishes', async () => {
  let finish;
  const finished = new Promise((r) => { finish = r; });
  const storage = fakeStorage();
  const e = await edgeWith(async (req, res) => {
    req.resume();
    if (req.method === 'POST') { await finished; return res.end('<CompleteMultipartUploadResult/>'); }
    req.on('end', () => res.end());
  }, active({ remainingBytes: 1e6 }), { storage });
  const aborted = new AbortController();
  const completing = fetch(`${e.url}/b/k?uploadId=u1`, { method: 'POST', body: '<x/>', headers: e.auth, signal: aborted.signal }).catch(() => null);
  while (!storage.calls.some((c) => c[0] === 'exists')) await tick();
  await tick();
  aborted.abort();
  await completing;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await fetch(`${e.url}/b/k`, { method: 'PUT', body: 'y', headers: e.auth })).status, 503, 'still locked while the completion runs');
  finish();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await fetch(`${e.url}/b/k`, { method: 'PUT', body: 'y', headers: e.auth })).status, 200);
  e.close();
});

test('edge: a batch delete is refused for a bad signature before its body arrives', async () => {
  const e = await edgeWith((_req, res) => res.end(), active(), { storage: fakeStorage({ signed: false }) });
  const status = await new Promise((resolve, reject) => {
    const req = http.request(`${e.url}/b?delete`, { method: 'POST', headers: e.auth }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.write('<Delete><Object>'); // and never finishes
  });
  assert.equal(status, 403);
  e.close();
});

test('edge: storage operations count against the per-key concurrency limit', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const storage = fakeStorage({ gate });
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end()); }, active({ access: 'append', remainingBytes: 1e9 }), { storage });
  const put = (i) => fetch(`${e.url}/b/k${i}`, { method: 'PUT', body: 'x', headers: e.auth });
  const first = Array.from({ length: 32 }, (_, i) => put(i));
  while (storage.calls.length < 32) await tick();
  assert.equal((await put(99)).status, 503, 'the 33rd concurrent check is refused');
  assert.equal(storage.calls.length, 32);
  release();
  assert.deepEqual((await Promise.all(first)).map((r) => r.status), Array(32).fill(200));
  e.close();
});

test('storesObject: only object and part uploads, and multipart completions', () => {
  const u = (path) => new URL(`http://x${path}`);
  assert.equal(storesObject('PUT', u('/b/k')), true);
  assert.equal(storesObject('PUT', u('/b/k?partNumber=1&uploadId=u')), true);
  assert.equal(storesObject('PUT', u('/b/k?X-Amz-Signature=s')), true);
  assert.equal(storesObject('PUT', u('/b/k?x-id=PutObject')), true, 'what AWS SDK v3 sends');
  for (const q of ['x-id=PutObject', 'partNumber=1', 'foo=1', 'uploadId=', 'uploadId=&partNumber=1']) {
    assert.equal(mayReplace('PUT', u(`/b/k?${q}`)), true, `rclone stores a whole object for ?${q}`);
  }
  assert.equal(mayReplace('PUT', u('/b/k?partNumber=1&uploadId=u')), false, 'a part');
  assert.equal(mayReplace('PUT', u('/b/k?tagging')), false, 'tags only');
  assert.equal(mayReplace('POST', u('/b/k?uploadId=u&partNumber=1')), true, 'rclone completes it');
  assert.equal(mayReplace('POST', u('/b/k?uploads')), true);
  assert.equal(storesObject('POST', u('/b/k?uploadId=u')), true);
  assert.equal(storesObject('PUT', u('/b')), false, 'creating a bucket');
  assert.equal(storesObject('PUT', u('/b/')), false);
  assert.equal(storesObject('PUT', u('/b/k?tagging')), false);
  assert.equal(storesObject('POST', u('/b?delete')), false);
  assert.equal(storesObject('POST', u('/b/k?uploads')), false);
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

test('edge: a malformed request target gets a 400 and the gateway keeps serving', async () => {
  const e = await edgeWith((_req, res) => res.end('ok'));
  const reply = await new Promise((resolve, reject) => {
    const socket = net.connect(e.port, '127.0.0.1', () => socket.write('GET http://[ HTTP/1.1\r\nHost: x\r\n\r\n'));
    let data = ''; socket.on('data', (c) => { data += c; }); socket.on('close', () => resolve(data)); socket.on('error', reject);
  });
  assert.match(reply, /^HTTP\/1\.1 400 /);
  assert.equal((await fetch(`${e.url}/b/k`, { headers: e.auth })).status, 200);
  e.close();
});

test('ledger: acknowledgements are idempotent and never cover later charges', () => {
  const ledger = createLedger('epoch-a');
  const T = 'u_aaaaaaaaaaaaaaaa';
  ledger.charge(T, 600);
  const first = ledger.boundary(T), second = ledger.boundary(T); // two overlapping measurements
  ledger.acknowledge(T, first);
  ledger.charge(T, 400);                                         // uploaded after both began
  ledger.acknowledge(T, second);                                 // must not clear the new 400
  assert.equal(ledger.pending(T), 400);
  ledger.acknowledge(T, first);
  assert.equal(ledger.pending(T), 400);
  ledger.acknowledge(T, 'other-epoch:99999');                    // boundary from before a restart
  ledger.acknowledge(T, 'epoch-a:not-a-number');
  assert.equal(ledger.pending(T), 400);
  ledger.acknowledge(T, ledger.boundary(T));
  assert.equal(ledger.pending(T), 0);
});

test('ledger: multipart parts stay charged until the upload completes and is measured', () => {
  const ledger = createLedger('epoch-a');
  const T = 'u_aaaaaaaaaaaaaaaa';
  ledger.chargePart(T, '/b/big\nu1', 1, 200);
  ledger.acknowledge(T, ledger.boundary(T)); // a storage measurement cannot see parts on local disk
  assert.equal(ledger.pending(T), 200);
  ledger.chargePart(T, '/b/big\nu1', 1, 200); // the same part again: not charged twice
  assert.equal(ledger.pending(T), 200);
  ledger.chargePart(T, '/b/big\nu1', 2, 200);
  const during = ledger.boundary(T);
  ledger.finishUpload(T, '/b/big\nu1', true);
  ledger.acknowledge(T, during);             // began before completion: does not cover the object
  assert.equal(ledger.pending(T), 400);
  ledger.acknowledge(T, ledger.boundary(T));
  assert.equal(ledger.pending(T), 0);
  ledger.chargePart(T, '/b/x\nu2', 1, 50);
  ledger.finishUpload(T, '/b/x\nu2', false); // aborted
  assert.equal(ledger.pending(T), 0);
});

test('ledger: abandoned multipart charges expire on their own', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const ledger = createLedger('epoch-a');
  const T = 'u_aaaaaaaaaaaaaaaa';
  ledger.chargePart(T, '/b/gone\nu9', 1, 900);
  t.mock.timers.tick(24 * 3600_000);
  assert.equal(ledger.pending(T), 900);
  t.mock.timers.tick(2 * 3600_000);
  assert.equal(ledger.pending(T), 0); // nothing else had to happen for the allowance to return
});

test('edge: quota is tracked per tenant across keys, cache refreshes and multipart uploads', async () => {
  const OTHER = 'HBRBBBBBBBBBBBBBBBBB', T = 'u_aaaaaaaaaaaaaaaa';
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end('<ok/>')); });
  const send = (id, method, path, size = 0) => fetch(`${e.url}${path}`, { method, body: size ? 'x'.repeat(size) : undefined, headers: e.authFor(id) }).then((r) => r.status);
  assert.equal(await send(ID, 'PUT', '/b/one', 600), 200);
  assert.equal(await send(OTHER, 'PUT', '/b/two', 600), 403, 'a second key of the same tenant must not get the allowance again');
  e.keys.invalidate({ accessKeyId: ID }); // cache expiry: the web app still reports the old measurement
  assert.equal(await send(ID, 'PUT', '/b/two', 600), 403);
  e.keys.invalidate({ tenant: T, measuredThrough: e.keys.ledger.boundary(T) }); // measured: allowance is back
  // multipart: parts fill the allowance, a measurement in between must not release them
  assert.equal(await send(OTHER, 'PUT', '/b/big?uploadId=u1&partNumber=1', 500), 200);
  e.keys.invalidate({ tenant: T, measuredThrough: e.keys.ledger.boundary(T) });
  assert.equal(await send(OTHER, 'PUT', '/b/big?uploadId=u1&partNumber=2', 500), 200);
  assert.equal(await send(OTHER, 'PUT', '/b/big?uploadId=u1&partNumber=2', 500), 200, 'retrying a part that was already counted is allowed');
  assert.equal(await send(ID, 'PUT', '/b/more', 1), 403);
  assert.equal(await send(OTHER, 'POST', '/b/big?uploadId=u1'), 200, 'completing already-counted parts is allowed');
  assert.equal(e.keys.ledger.pending(T), 1000);
  // an aborted upload gives its bytes back
  e.keys.invalidate({ tenant: T, measuredThrough: e.keys.ledger.boundary(T) });
  assert.equal(await send(ID, 'PUT', '/b/tmp?uploadId=u2&partNumber=1', 300), 200);
  assert.equal(await send(ID, 'DELETE', '/b/tmp?uploadId=u2'), 200);
  assert.equal(e.keys.ledger.pending(T), 0);
  e.close();
});

test('edge: a chunked upload that outgrows its declared size is cut off', async () => {
  let stored = false;
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => { stored = true; res.end(); }); });
  const status = await new Promise((resolve, reject) => {
    const req = http.request(`${e.url}/b/liar`, { method: 'PUT', headers: { ...e.auth, 'x-amz-decoded-content-length': '100' } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve('connection closed'));
    req.write(Buffer.alloc(64 * 1024)); req.write(Buffer.alloc(64 * 1024)); req.end();
  });
  assert.ok(status === 400 || status === 'connection closed', String(status));
  assert.equal(stored, false);
  assert.equal(e.keys.ledger.pending('u_aaaaaaaaaaaaaaaa'), 0);
  e.close();
});

test('edge: parallel uploads cannot all pass the quota check during the disk check', async () => {
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => setTimeout(() => res.end(), 50)); }, active(),
    { minFreeBytes: 1, freeBytes: () => new Promise((r) => setTimeout(() => r(1e12), 50)) });
  const put = (n) => fetch(`${e.url}/b/k${n}`, { method: 'PUT', body: 'x'.repeat(600), headers: e.auth });
  const statuses = (await Promise.all([put(1), put(2)])).map((r) => r.status).sort();
  assert.deepEqual(statuses, [200, 403]);
  e.close();
});

test('edge: rclone sees the headers before any body, so a request it refuses frees its slot at once', async () => {
  const e = await edgeWith((req, res) => { res.writeHead(403); res.end('<Error><Code>SignatureDoesNotMatch</Code></Error>'); });
  // Headers sent, the 100-byte body never: rclone must still get to answer.
  const req = http.request(`${e.url}/b/k`, { method: 'PUT', headers: { ...e.auth, 'content-length': '100' } });
  req.flushHeaders();
  const status = await new Promise((resolve, reject) => {
    req.on('response', (r) => { r.resume(); resolve(r.statusCode); });
    req.on('error', reject);
    setTimeout(() => reject(new Error('no answer: the edge held the headers back')), 3000).unref();
  });
  req.destroy();
  assert.equal(status, 403);
  e.close();
});

test('edge: low disk refuses a PUT that would not fit, never the completion that frees space', async () => {
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end()); }, active(),
    { minFreeBytes: 100, freeBytes: async () => 120 });
  assert.equal((await fetch(`${e.url}/b/small`, { method: 'PUT', body: 'x'.repeat(10), headers: e.auth })).status, 200);
  assert.equal((await fetch(`${e.url}/b/big`, { method: 'PUT', body: 'x'.repeat(30), headers: e.auth })).status, 503);
  assert.equal((await fetch(`${e.url}/b/k?uploadId=u1`, { method: 'POST', body: '<x/>', headers: e.auth })).status, 200);
  e.close();
});

test('edge: parallel uploads cannot all pass the disk check while their keys are looked up', async () => {
  // The key lookup waits until both uploads are inside it, so both pass the first disk check
  // before either is counted. A fixed delay flaked on slow CI, when the second came in after the first ended.
  let arrived = 0, bothIn;
  const barrier = new Promise((r) => { bothIn = r; });
  const slow = { ledger: createLedger(), get: async () => { if (++arrived === 2) bothIn(); await barrier; return active({ remainingBytes: 1e9 }); } };
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end()); }, active(),
    { keys: slow, minFreeBytes: 100, freeBytes: async () => 200 });
  const put = (n) => fetch(`${e.url}/b/k${n}`, { method: 'PUT', body: 'x'.repeat(80), headers: e.auth });
  try {
    const statuses = (await Promise.all([put(1), put(2)])).map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 503]);
  } finally { e.close(); }
});

test('edge: server-side copies are refused', async () => {
  let hits = 0;
  const e = await edgeWith((_req, res) => { hits++; res.end(); });
  for (const path of ['/b/copy', '/b/copy?uploadId=u1&partNumber=1']) {
    const response = await fetch(`${e.url}${path}`, { method: 'PUT', headers: { ...e.auth, 'x-amz-copy-source': '/b/original' } });
    assert.equal(response.status, 501);
  }
  assert.equal(hits, 0);
  e.close();
});

test('edge: a failed CompleteMultipartUpload can be corrected and retried', async () => {
  let hits = 0;
  const e = await edgeWith((req, res) => { hits++; req.resume(); req.on('end', () => { if (hits === 1) { res.writeHead(400); res.end('<Error><Code>InvalidPart</Code></Error>'); } else res.end('<CompleteMultipartUploadResult/>'); }); });
  const complete = () => fetch(`${e.url}/b/big?uploadId=u7`, { method: 'POST', body: '<x/>', headers: e.auth });
  assert.equal((await complete()).status, 400);
  assert.equal((await complete()).status, 200, 'the corrected request must reach the backend');
  assert.equal((await complete()).status, 200);
  assert.equal(hits, 2, 'a late retry of the successful completion is answered from memory');
  e.close();
});

test('key cache: a lookup that was in flight during an invalidation is not trusted', async () => {
  let calls = 0, release;
  const answers = [{ ...active() }, { ...active({ status: 'revoked' }) }];
  const fetchImpl = async () => {
    const body = answers[Math.min(calls++, 1)];
    if (calls === 1) await new Promise((r) => { release = r; }); // the first answer is delayed
    return { status: 200, json: async () => body };
  };
  const keys = createKeyCache({ webUrl: 'http://web', token: 't', fetchImpl });
  const pending = keys.get(ID);
  await new Promise((r) => setImmediate(r));
  keys.invalidate({ accessKeyId: ID }); // revoked while the "active" answer is on its way
  release();
  assert.equal((await pending).status, 'revoked');
  assert.equal((await keys.get(ID)).status, 'revoked');
  assert.equal(calls, 2);
});

test('key cache: made-up access key IDs cannot grow it without bound', async () => {
  let now = 0;
  const realNow = Date.now; Date.now = () => now;
  try {
    const fetchImpl = async (url) => (url.endsWith(`/${ID}`) ? { status: 200, json: async () => active() } : { status: 404 });
    const keys = createKeyCache({ webUrl: 'http://web', token: 't', maxEntries: 50, fetchImpl });
    await keys.get(ID);
    for (let i = 0; i < 500; i++) { now += 1; await keys.get(`HBRFAKE${String(i).padStart(10, '0')}`); }
    assert.ok(keys.size <= 50, `cache holds ${keys.size} entries`);
    now += 20_000; // every miss has expired; the next insert sweeps them
    for (let i = 0; i < 50; i++) await keys.get(`HBRMORE${String(i).padStart(10, '0')}`);
    assert.ok(keys.size <= 50);
  } finally { Date.now = realNow; }
});

test('edge: a chunked upload declaring zero bytes cannot carry a body', async () => {
  assert.equal(bodyCap({ 'content-length': '5' }, 5), null);
  assert.equal(bodyCap({ 'transfer-encoding': 'chunked' }, 0), 4096);
  let stored = false;
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => { stored = true; res.end(); }); }, active({ remainingBytes: 1 }));
  const status = await new Promise((resolve) => {
    const req = http.request(`${e.url}/b/liar`, { method: 'PUT', headers: { ...e.auth, 'x-amz-decoded-content-length': '0' } }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve('connection closed'));
    req.write(Buffer.alloc(50_000)); req.write(Buffer.alloc(50_000)); req.end();
  });
  assert.ok(status === 400 || status === 'connection closed', String(status));
  assert.equal(stored, false);
  e.close();
});

test('edge: a chunked batch delete is read whole and not held to the upload body cap', async () => {
  const storage = fakeStorage();
  const e = await edgeWith((_req, res) => res.end(), active(), { storage });
  const xml = `<Delete>${'<Object><Key>some/object/key</Key></Object>'.repeat(200)}</Delete>`;
  const status = await new Promise((resolve, reject) => {
    const req = http.request(`${e.url}/b?delete`, { method: 'POST', headers: e.auth }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.write(xml); req.end(); // no Content-Length: sent with chunked transfer encoding
  });
  assert.equal(status, 200);
  assert.ok(storage.calls.some((c) => c[0] === 'open'));
  assert.equal(storage.calls.find((c) => c[0] === 'toTrash')[2].length, 200);
  e.close();
});

test('edge: a CompleteMultipartUpload whose body never arrived does not block the retry', async () => {
  let finished = 0;
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => { finished++; res.end('<CompleteMultipartUploadResult/>'); }); });
  await new Promise((resolve) => {
    const socket = net.connect(e.port, '127.0.0.1', () => {
      socket.write(`POST /b/big?uploadId=u8 HTTP/1.1\r\nHost: x\r\nAuthorization: ${e.auth.authorization}\r\nContent-Length: 500\r\n\r\n<partial`);
      setTimeout(() => { socket.destroy(); setTimeout(resolve, 100); }, 100);
    });
  });
  const retry = await fetch(`${e.url}/b/big?uploadId=u8`, { method: 'POST', body: '<x/>', headers: e.auth, signal: AbortSignal.timeout(5000) });
  assert.equal(retry.status, 200);
  assert.equal(finished, 1);
  e.close();
});

test('edge: a measurement acknowledged during the disk check does not hand quota out twice', async () => {
  const T = 'u_aaaaaaaaaaaaaaaa';
  let remaining = 1000, checks = 0, duringCheck = null;
  const e = await edgeWith((req, res) => { req.resume(); req.on('end', () => res.end()); }, () => active({ remainingBytes: remaining }),
    { minFreeBytes: 1, freeBytes: async () => { if (++checks === 2) await duringCheck(); return 1e12; } });
  const put = (name) => fetch(`${e.url}/b/${name}`, { method: 'PUT', body: 'x'.repeat(600), headers: e.auth }).then((r) => r.status);
  assert.equal(await put('one'), 200);
  duringCheck = async () => { // the web app stores the measurement and tells the gateway, mid-request
    remaining = 400;
    e.keys.invalidate({ tenant: T, measuredThrough: e.keys.ledger.boundary(T) });
  };
  assert.equal(await put('two'), 403);
  e.close();
});

test('trash: moves into one deletion folder, then removes the folders that emptied', async () => {
  const runs = [];
  const notEmpty = new Set(['db']);
  const runImpl = async (_config, args) => {
    if (args[0] === 'lsjson') {
      const name = args[2].split(':')[1];
      return name.endsWith('/gone') ? { code: 3 } : { code: 0, stdout: JSON.stringify({ IsDir: name.endsWith('/folder') }) };
    }
    runs.push(args.filter((a) => !a.startsWith('/')));
    if (args[0] === 'rmdir') return { code: notEmpty.has(args[1].split(':')[1].slice('b/'.length)) ? 1 : 0 };
    return { code: args[0] === 'moveto' && args[1].endsWith('/gone') ? 3 : 0 };
  };
  const storage = createStorage({ config: { tempDir: tmpdir() }, webUrl: 'http://web', token: 't', runImpl, now: () => Date.UTC(2026, 11, 25) });
  await storage.toTrash({}, 'b', ['db/2026/dump.sql']);
  assert.match(runs[0].join(' '), /^moveto harbor_tenant:b\/db\/2026\/dump\.sql harbor_tenant:\.trash\/20261225T000000000Z-[a-z2-7]{4}\/b\/db\/2026\/dump\.sql$/);
  assert.deepEqual(runs.slice(1), [['rmdir', 'harbor_tenant:b/db/2026'], ['rmdir', 'harbor_tenant:b/db']], 'stops at a folder that is not empty');
  runs.length = 0;
  await storage.toTrash({}, 'b', ['gone']);
  assert.equal(runs.length, 0, 'an object that is not there is no error, and nothing is moved');
  await storage.toTrash({}, 'b', ['folder']);
  assert.equal(runs.length, 0, 'a folder of that name is not the object: what is under it stays');
  assert.equal(await storage.exists({}, 'b', 'folder'), false);
  assert.equal(await storage.exists({}, 'b', 'x/1'), true);
  runs.length = 0;
  await storage.toTrash({}, 'b', ['x/1', 'x/2', 'top']);
  assert.equal(runs[0][0], 'move');
  assert.ok(runs[0].includes('--files-from-raw'));
  assert.deepEqual(runs.slice(1), [['rmdir', 'harbor_tenant:b/x']]);
  await assert.rejects(createStorage({ config: { tempDir: tmpdir() }, webUrl: 'http://web', token: 't', runImpl: async () => ({ code: 1 }) }).toTrash({}, 'b', ['k']));
});
