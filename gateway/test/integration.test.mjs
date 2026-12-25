// End to end against the real image: rclone + auth proxy + edge + admin, with a stub web app
// and a local folder standing in for pCloud. Needs Docker. No cloud credentials are used.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../src/crypto.mjs';

const IMAGE = process.env.HARBOR_TEST_IMAGE ?? 'harbor-gateway:test';
const TOKEN = randomBytes(24).toString('hex');
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });

const tenants = {
  u_aaaaaaaaaaaaaaaa: { wrappedPassword: wrap(publicKey, 'password-a'), wrappedPassword2: wrap(publicKey, 'salt-a') },
  u_bbbbbbbbbbbbbbbb: { wrappedPassword: wrap(publicKey, 'password-b'), wrappedPassword2: wrap(publicKey, 'salt-b') },
};
const key = (tenant, over = {}) => ({ status: 'active', readOnly: false, tenant, writable: true, remainingBytes: 10_000_000, secret: randomBytes(20).toString('hex'), ...over });
const keys = {
  HBRA1AAAAAAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa'),
  HBRA2AAAAAAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa'),
  HBRAROAAAAAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa', { readOnly: true }),
  HBRAAPPENDAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa', { access: 'append' }),
  HBRAREVOKEAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa'),
  HBRAREADAAAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa', { readOnly: true }), // first used after the trash test's changes: no cached listing
  HBRATRASHAAAAAAAAAAA: key('u_aaaaaaaaaaaaaaaa'), // first used by the trash test, so it sees the bucket the dashboard just made
  HBRB1BBBBBBBBBBBBBBB: key('u_bbbbbbbbbbbbbbbb'),
};
const activity = [];

// Stub of the web app's internal API.
const web = http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.writeHead(401); return res.end(); }
  const id = /^\/api\/internal\/keys\/(\w+)$/.exec(req.url)?.[1];
  if (req.method === 'GET' && id) {
    const k = keys[id];
    if (!k) { res.writeHead(404); return res.end(); }
    const { secret, ...state } = k;
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ...state, ...tenants[k.tenant], wrappedSecret: wrap(publicKey, secret) }));
  }
  if (req.method === 'POST' && req.url === '/api/internal/activity') {
    let body = ''; for await (const c of req) body += c;
    activity.push(JSON.parse(body)); res.writeHead(200); return res.end('{}');
  }
  res.writeHead(404); res.end();
});

let dir, container, s3, adminUrl;

function sign(method, path, { id, body = Buffer.alloc(0), query = {}, headers = {} }) {
  const url = new URL(s3);
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const hash = createHash('sha256').update(body).digest('hex');
  const all = { host: url.host, 'x-amz-date': amzDate, 'x-amz-content-sha256': hash, ...headers };
  const names = Object.keys(all).sort();
  const qs = Object.keys(query).sort().map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`).join('&');
  const canonical = [method, path, qs, ...names.map((n) => `${n}:${all[n]}`), '', names.join(';'), hash].join('\n');
  const scope = `${day}/us-east-1/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
  let k = `AWS4${keys[id].secret}`;
  for (const part of [day, 'us-east-1', 's3', 'aws4_request']) k = createHmac('sha256', k).update(part).digest();
  const signature = createHmac('sha256', k).update(toSign).digest('hex');
  all.authorization = `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
  delete all.host;
  return { url: `${s3}${path}${qs ? `?${qs}` : ''}`, headers: all };
}
async function s3call(id, method, path, body, query) {
  const payload = body === undefined ? undefined : Buffer.from(body);
  const signed = sign(method, path, { id, body: payload, query });
  const response = await fetch(signed.url, { method, headers: signed.headers, body: payload });
  return { status: response.status, text: await response.text(), etag: response.headers.get('etag') };
}
async function admin(path, body) {
  const response = await fetch(`${adminUrl}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${TOKEN}` } });
  return { status: response.status, body: await response.json() };
}
const A = 'u_aaaaaaaaaaaaaaaa';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
// The container's user owns what it writes, so look at the backend from inside the container.
const stored = (path) => docker('exec', container, 'find', `/store/${path}`, '-mindepth', '1').split('\n').filter(Boolean);

before(async () => {
  await new Promise((r) => web.listen(0, '0.0.0.0', r));
  dir = mkdtempSync(join(process.env.HARBOR_TEST_TMP ?? tmpdir(), 'harbor-it-'));
  mkdirSync(join(dir, 'store')); mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'key.pem'), privateKey);
  writeFileSync(join(dir, 'rclone.conf'), '[storage]\ntype = alias\nremote = /store\n');
  for (const p of ['', 'store', 'data', 'key.pem', 'rclone.conf']) chmodSync(join(dir, p), p.includes('.') ? 0o644 : 0o777); // container runs as "node"
  container = docker('run', '-d', '--add-host=host.docker.internal:host-gateway', '-p', '127.0.0.1::8080', '-p', '127.0.0.1::8090',
    '-v', `${dir}/store:/store`, '-v', `${dir}/data:/data`, '-v', `${dir}/key.pem:/run/secrets/gateway-key.pem:ro`, '-v', `${dir}/rclone.conf:/config/rclone/rclone.conf:ro`,
    '-e', 'HARBOR_STORAGE_MODE=config', '-e', 'HARBOR_GATEWAY_KEY_FILE=/run/secrets/gateway-key.pem', '-e', `HARBOR_WEB_URL=http://host.docker.internal:${web.address().port}`,
    '-e', `HARBOR_INTERNAL_TOKEN=${TOKEN}`, '-e', 'HARBOR_MIN_FREE_DISK_MB=0', IMAGE);
  const port = (p) => docker('port', container, p).split('\n')[0].split(':').pop();
  s3 = `http://127.0.0.1:${port('8080')}`; adminUrl = `http://127.0.0.1:${port('8090')}`;
  for (let i = 0; i < 60; i++) {
    if ((await fetch(`${adminUrl}/healthz`).catch(() => null))?.ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`gateway did not become healthy:\n${docker('logs', container)}`);
});
after(() => {
  if (container) { try { docker('exec', '-u', '0', container, 'chmod', '-R', 'a+rwX', '/store', '/data'); } catch {} try { docker('rm', '-f', container); } catch {} }
  web.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test('admin listener requires the internal token', async () => {
  const response = await fetch(`${adminUrl}/invalidate`, { method: 'POST', body: '{}', headers: { authorization: 'Bearer wrong' } });
  assert.equal(response.status, 401);
  assert.equal((await admin('/buckets/create', { tenant: '../x', ...tenants[A], name: 'backups' })).status, 400);
  assert.equal((await admin('/buckets/create', { tenant: A, ...tenants[A], name: '../up' })).status, 400);
});

test('a bucket created by the dashboard is visible to that tenant\'s keys only', async () => {
  assert.equal((await admin('/buckets/create', { tenant: A, ...tenants[A], name: 'backups' })).status, 200);
  const mine = await s3call('HBRA1AAAAAAAAAAAAAAA', 'GET', '/');
  assert.equal(mine.status, 200);
  assert.match(mine.text, /<Name>backups<\/Name>/);
  const theirs = await s3call('HBRB1BBBBBBBBBBBBBBB', 'GET', '/');
  assert.equal(theirs.status, 200);
  assert.doesNotMatch(theirs.text, /backups/);
});

test('two keys of one tenant share data; another tenant cannot reach it', async () => {
  assert.equal((await s3call('HBRA1AAAAAAAAAAAAAAA', 'PUT', '/backups/dump.sql', 'hello harbor')).status, 200);
  const second = await s3call('HBRA2AAAAAAAAAAAAAAA', 'GET', '/backups/dump.sql');
  assert.equal(second.status, 200);
  assert.equal(second.text, 'hello harbor');
  assert.equal((await s3call('HBRB1BBBBBBBBBBBBBBB', 'GET', '/backups/dump.sql')).status, 404);
  // fetch() normalises ../ before sending, so this is refused as a signature mismatch or as not found
  assert.ok([403, 404].includes((await s3call('HBRB1BBBBBBBBBBBBBBB', 'GET', `/../${A}/backups/dump.sql`)).status));
});

test('bucket and object names are encrypted on the backend', () => {
  const names = stored(`Harbor/${A}`);
  assert.ok(names.length >= 2);
  for (const n of names) assert.doesNotMatch(n, /backups|dump/);
});

test('wrong secret, unknown key and anonymous requests are refused', async () => {
  const real = keys.HBRA1AAAAAAAAAAAAAAA.secret;
  keys.HBRA1AAAAAAAAAAAAAAA.secret = 'not-the-secret';
  const forged = await s3call('HBRA1AAAAAAAAAAAAAAA', 'GET', '/backups/dump.sql');
  keys.HBRA1AAAAAAAAAAAAAAA.secret = real;
  assert.equal(forged.status, 403);
  keys.HBRNOBODYAAAAAAAAAAA = key(A); const unknown = sign('GET', '/', { id: 'HBRNOBODYAAAAAAAAAAA' }); delete keys.HBRNOBODYAAAAAAAAAAA;
  assert.equal((await fetch(unknown.url, { headers: unknown.headers })).status, 403);
  assert.equal((await fetch(`${s3}/backups/dump.sql`)).status, 403);
});

test('a read-only key can read but not write or delete', async () => {
  assert.equal((await s3call('HBRAROAAAAAAAAAAAAAA', 'GET', '/backups/dump.sql')).status, 200);
  const put = await s3call('HBRAROAAAAAAAAAAAAAA', 'PUT', '/backups/nope', 'x');
  assert.equal(put.status, 403);
  assert.match(put.text, /read only/);
  assert.equal((await s3call('HBRAROAAAAAAAAAAAAAA', 'DELETE', '/backups/dump.sql')).status, 403);
});

test('an append-only key adds new objects but cannot replace or delete them', async () => {
  // Its own bucket, removed at the end, so the usage and explorer tests below see only theirs.
  const A1 = 'HBRAAPPENDAAAAAAAAAA';
  assert.equal((await admin('/buckets/create', { tenant: A, ...tenants[A], name: 'append-test' })).status, 200);
  assert.equal((await s3call(A1, 'PUT', '/append-test/one.sql', 'first')).status, 200);
  assert.equal((await s3call(A1, 'GET', '/append-test/one.sql')).text, 'first');
  const again = await s3call(A1, 'PUT', '/append-test/one.sql', 'overwritten');
  assert.equal(again.status, 403);
  assert.match(again.text, /not replace/);
  assert.equal((await s3call(A1, 'PUT', '/backups/dump.sql', 'x')).status, 403, 'an object another key wrote');
  assert.equal((await s3call(A1, 'POST', '/append-test/one.sql', '', { uploads: '' })).status, 403, 'nor through a multipart upload');
  assert.equal((await s3call(A1, 'DELETE', '/append-test/one.sql')).status, 403);
  assert.equal((await s3call(A1, 'DELETE', '/append-test')).status, 403);
  assert.equal((await s3call(A1, 'GET', '/append-test/one.sql')).text, 'first');
  assert.equal((await admin('/buckets/delete', { tenant: A, ...tenants[A], name: 'append-test' })).status, 200);
});

test('revocation applies immediately after the web app invalidates the key', async () => {
  assert.equal((await s3call('HBRAREVOKEAAAAAAAAAA', 'GET', '/backups/dump.sql')).status, 200);
  keys.HBRAREVOKEAAAAAAAAAA.status = 'revoked';
  assert.equal((await admin('/invalidate', { accessKeyId: 'HBRAREVOKEAAAAAAAAAA' })).status, 200);
  const after = await s3call('HBRAREVOKEAAAAAAAAAA', 'GET', '/backups/dump.sql');
  assert.equal(after.status, 403);
  assert.match(after.text, /InvalidAccessKeyId/);
});

test('quota: oversize uploads are refused; a full account can still read and delete', async () => {
  assert.equal((await s3call('HBRA2AAAAAAAAAAAAAAA', 'PUT', '/backups/old.sql', 'old')).status, 200);
  keys.HBRA2AAAAAAAAAAAAAAA.remainingBytes = 5;
  await admin('/invalidate', { accessKeyId: 'HBRA2AAAAAAAAAAAAAAA' });
  const big = await s3call('HBRA2AAAAAAAAAAAAAAA', 'PUT', '/backups/big', 'more than five bytes');
  assert.equal(big.status, 403);
  assert.match(big.text, /QuotaExceeded/);
  keys.HBRA2AAAAAAAAAAAAAAA.writable = false;
  await admin('/invalidate', { tenant: A });
  assert.equal((await s3call('HBRA2AAAAAAAAAAAAAAA', 'PUT', '/backups/tiny', 'x')).status, 403);
  assert.equal((await s3call('HBRA2AAAAAAAAAAAAAAA', 'GET', '/backups/dump.sql')).status, 200);
  assert.equal((await s3call('HBRA2AAAAAAAAAAAAAAA', 'DELETE', '/backups/old.sql')).status, 204);
});

test('presigned URLs work for up to 7 days, and longer ones are refused (by rclone)', async () => {
  const presign = (id, path, expires) => {
    const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
    const day = amzDate.slice(0, 8), scope = `${day}/us-east-1/s3/aws4_request`;
    const query = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${id}/${scope}`, 'X-Amz-Date': amzDate,
      'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': 'host' };
    const qs = Object.keys(query).sort().map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`).join('&');
    const canonical = ['GET', path, qs, `host:${new URL(s3).host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
    let k = `AWS4${keys[id].secret}`;
    for (const part of [day, 'us-east-1', 's3', 'aws4_request']) k = createHmac('sha256', k).update(part).digest();
    return `${s3}${path}?${qs}&X-Amz-Signature=${createHmac('sha256', k).update(toSign).digest('hex')}`;
  };
  const week = await fetch(presign('HBRA1AAAAAAAAAAAAAAA', '/backups/dump.sql', 604800));
  assert.equal(week.status, 200);
  assert.equal(await week.text(), 'hello harbor');
  const longer = await fetch(presign('HBRA1AAAAAAAAAAAAAAA', '/backups/dump.sql', 700000));
  assert.equal(longer.status, 403);
  await longer.text();
});

test('a read-and-write key\'s deletes and overwrites go to the trash, which only the dashboard reaches', async () => {
  const W = 'HBRATRASHAAAAAAAAAAA', R = 'HBRAREADAAAAAAAAAAAA';
  const trash = (path) => admin('/trash/list', { tenant: A, ...tenants[A], path });
  // Every trashed file of this test's bucket: "<path in bucket>" -> [deletion folder, size].
  async function trashed() {
    const found = new Map();
    async function walk(path, rel) {
      for (const e of (await trash(path)).body.entries) {
        if (e.dir) await walk(`${path}/${e.name}`, rel === null ? '' : `${rel}${e.name}/`);
        else if (rel !== null) found.set(`${rel}${e.name}`, [path.split('/')[0], e.size]);
      }
    }
    for (const d of (await trash('')).body.entries) {
      if ((await trash(d.name)).body.entries.some((e) => e.name === 'trash-test')) await walk(`${d.name}/trash-test`, '');
    }
    return found;
  }
  assert.equal((await admin('/buckets/create', { tenant: A, ...tenants[A], name: 'trash-test' })).status, 200);
  for (const [k, v] of [['a.sql', 'aaa'], ['dir/b.sql', 'bbbb'], ['c.sql', 'cc']]) assert.equal((await s3call(W, 'PUT', `/trash-test/${k}`, v)).status, 200);
  assert.equal((await s3call(W, 'PUT', '/trash-test/a.sql', 'AAAAA')).status, 200, 'an overwrite');
  assert.equal((await s3call(W, 'DELETE', '/trash-test/dir/b.sql')).status, 204);
  const batch = await s3call(W, 'POST', '/trash-test', '<Delete><Object><Key>c.sql</Key></Object><Object><Key>never.sql</Key></Object></Delete>', { delete: '' });
  assert.equal(batch.status, 200);
  assert.match(batch.text, /<Deleted><Key>c\.sql<\/Key><\/Deleted>/);

  assert.equal((await s3call(R, 'GET', '/trash-test/a.sql')).text, 'AAAAA');
  for (const gone of ['dir/b.sql', 'c.sql']) assert.equal((await s3call(R, 'GET', `/trash-test/${gone}`)).status, 404, gone);
  assert.deepEqual(Object.fromEntries([...(await trashed())].map(([k, [, size]]) => [k, size])), { 'a.sql': 3, 'dir/b.sql': 4, 'c.sql': 2 });
  const listed = await s3call(W, 'GET', '/');
  assert.match(listed.text, /<Name>trash-test<\/Name>/);
  assert.doesNotMatch(listed.text, /\.trash/);
  assert.equal((await s3call(W, 'GET', '/.trash')).status, 404);
  assert.equal((await s3call(W, 'DELETE', '/.trash')).status, 404);
  const usage = (await admin('/usage', { tenant: A, ...tenants[A] })).body;
  assert.ok(!usage.buckets.some((b) => b.name.startsWith('.')));
  assert.ok(usage.trash.bytes >= 9 && usage.trash.objects >= 3, JSON.stringify(usage.trash));
  assert.equal(usage.bytes, usage.buckets.reduce((sum, b) => sum + b.bytes, usage.trash.bytes), 'the trash counts against the quota');
  assert.ok(Date.parse(usage.trash.oldest) <= Date.now());

  const files = await trashed();
  const [bFolder] = files.get('dir/b.sql');
  assert.deepEqual((await admin('/trash/restore', { tenant: A, ...tenants[A], path: `${bFolder}/trash-test/dir/b.sql` })).body, { left: 0 });
  const [aFolder] = files.get('a.sql');
  assert.deepEqual((await admin('/trash/restore', { tenant: A, ...tenants[A], path: `${aFolder}/trash-test/a.sql` })).body, { left: 1 }, 'a.sql exists again: the old version stays in the trash');
  for (const path of ['../x', `${aFolder}/../../x`, `${aFolder}/trash-test/../..`]) {
    assert.equal((await admin('/trash/restore', { tenant: A, ...tenants[A], path })).status, 400, path);
  }
  assert.equal((await admin('/trash/delete', { tenant: A, ...tenants[A], path: `${aFolder}/trash-test/a.sql` })).status, 200);
  assert.equal((await admin('/trash/purge', { tenant: A, ...tenants[A] })).body.purged, 0, 'nothing is 30 days old');
  const after = await trashed();
  assert.deepEqual([...after.keys()], ['c.sql']);
  const [cFolder] = after.get('c.sql');
  assert.deepEqual((await admin('/trash/restore', { tenant: A, ...tenants[A], path: cFolder, dir: true })).body, { left: 0 }, 'a whole deletion');
  assert.deepEqual((await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'trash-test' })).body.entries.map((e) => e.name).sort(), ['a.sql', 'c.sql', 'dir']);
  assert.equal((await trashed()).size, 0);
  assert.equal((await s3call('HBRB1BBBBBBBBBBBBBBB', 'GET', '/trash-test/dir/b.sql')).status, 404, 'another tenant');

  assert.equal((await admin('/trash/delete', { tenant: A, ...tenants[A] })).status, 200, 'empty the trash');
  assert.deepEqual((await trash('')).body, { entries: [], total: 0 });
  assert.equal((await admin('/buckets/delete', { tenant: A, ...tenants[A], name: 'trash-test' })).status, 200);
});

test('usage reports per-bucket size and object count', async () => {
  const usage = await admin('/usage', { tenant: A, ...tenants[A] });
  assert.equal(usage.status, 200);
  assert.deepEqual(usage.body.buckets, [{ name: 'backups', bytes: 12, objects: 1 }]);
  assert.deepEqual(usage.body.trash, { bytes: 0, objects: 0, oldest: null });
  assert.equal(usage.body.bytes, 12);
  const empty = await admin('/usage', { tenant: 'u_cccccccccccccccc', ...tenants[A] });
  assert.deepEqual(empty.body.buckets, []);
  assert.equal(empty.body.bytes, 0);
  assert.match(empty.body.measuredThrough, /^[0-9a-f-]{36}:0$/);
});

test('the dashboard explorer lists one folder at a time, inside the bucket only', async () => {
  assert.equal((await s3call('HBRA1AAAAAAAAAAAAAAA', 'PUT', '/backups/db/2026/a.sql', 'abc')).status, 200);
  assert.equal((await s3call('HBRA1AAAAAAAAAAAAAAA', 'PUT', '/backups/db/b.sql', 'd')).status, 200);
  const top = await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'backups' });
  assert.equal(top.status, 200);
  assert.deepEqual(top.body.entries.map(({ name, dir, size }) => ({ name, dir, size })),
    [{ name: 'db', dir: true, size: 4 }, { name: 'dump.sql', dir: false, size: 12 }]); // folders first, sized by their contents
  assert.equal(top.body.total, 2);
  assert.match(top.body.entries[1].modified, /^\d{4}-\d\d-\d\dT/);
  const deep = await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'backups', path: 'db/2026' });
  assert.deepEqual(deep.body.entries.map((e) => e.name), ['a.sql']);
  assert.deepEqual((await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'backups', path: 'db' })).body.entries.map(({ name, size }) => ({ name, size })),
    [{ name: '2026', size: 3 }, { name: 'b.sql', size: 1 }]);
  // A folder is as recent as its newest file, however deep: db holds 2026/a.sql and the later b.sql.
  const inDb = (await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'backups', path: 'db' })).body.entries;
  assert.equal(inDb[0].modified, deep.body.entries[0].modified);
  assert.equal(top.body.entries[0].modified, [inDb[0], inDb[1]].sort((x, y) => Date.parse(y.modified) - Date.parse(x.modified))[0].modified);
  assert.deepEqual((await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'backups', path: 'gone' })).body, { entries: [], total: 0 });
  for (const path of ['..', '../x', 'db/..', '/db', 'db/', 'db//2026', './db', 'a\nb']) {
    assert.equal((await admin('/buckets/list', { tenant: A, ...tenants[A], name: 'backups', path })).status, 400, path);
  }
  assert.equal((await admin('/buckets/list', { tenant: A, ...tenants[A], name: '..' })).status, 400);
  // Another tenant sees only its own (empty) storage under the same names.
  const B = 'u_bbbbbbbbbbbbbbbb';
  assert.deepEqual((await admin('/buckets/list', { tenant: B, ...tenants[B], name: 'backups', path: 'db' })).body, { entries: [], total: 0 });
});

test('bucket delete and tenant purge remove data', async () => {
  assert.equal((await admin('/buckets/delete', { tenant: A, ...tenants[A], name: 'backups' })).status, 200);
  assert.deepEqual((await admin('/usage', { tenant: A, ...tenants[A] })).body.buckets, []);
  assert.equal((await admin('/tenants/purge', { tenant: A })).status, 200);
  assert.ok(!stored('Harbor').some((path) => path.includes(A)));
});
