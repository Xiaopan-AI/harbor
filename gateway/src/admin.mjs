// Private listener for the web app: cache invalidation and per-tenant storage operations.
// Never publish this port; every route except /healthz needs the shared internal token.
import http from 'node:http';
import { BUCKET, TENANT, tokenEquals, unwrap } from './crypto.mjs';
import { rcloneEnv, run, tenantEnv } from './rclone.mjs';
import { RETENTION_MS, STAMP, stampTime, TRASH } from './trash.mjs';

const MAX_BODY = 64 * 1024;
const LIST_MAX = 1000;
// A file or folder inside one deletion folder of the trash: `<stamp>` or `<stamp>/<bucket>[/path…]`.
const IN_DELETION = /^\d{8}T\d{9}Z-[a-z2-7]{4}(?:\/[a-z0-9][a-z0-9-]{1,61}[a-z0-9](?:\/(?!\.\.?(?:\/|$))[^/\x00-\x1f]{1,255})*)?$/;
// A folder inside a bucket, as the explorer builds it from names it was shown: empty for the
// bucket itself, otherwise segments without control characters, never "." or "..", and no
// leading, trailing or doubled slash. This keeps a listing inside its bucket.
const FOLDER = /^(?:(?!\.\.?(?:\/|$))[^/\x00-\x1f]{1,255})(?:\/(?!\.\.?(?:\/|$))[^/\x00-\x1f]{1,255})*$|^$/;

async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) throw new Error('body too large'); chunks.push(chunk); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

class Invalid extends Error {}
const need = (pattern, value, name) => { if (!pattern.test(value ?? '')) throw new Invalid(`invalid ${name}`); return value; };

export function createAdmin({ config, keys }) {
  const ok = async (result) => { if (result.code !== 0) throw new Error(`rclone exited ${result.code}`); return result; };
  // Web holds only wrapped crypt passwords; they are unwrapped here, per request.
  const cryptEnv = (body) => tenantEnv(config, need(TENANT, body.tenant, 'tenant'), {
    password: unwrap(config.privateKey, body.wrappedPassword), password2: unwrap(config.privateKey, body.wrappedPassword2) });

  // Deletion folders in the trash, oldest first.
  async function deletions(env) {
    const listing = await run(config, ['lsjson', `harbor_tenant:${TRASH}`, '--dirs-only'], env);
    if (listing.code === 3) return [];
    if (listing.code !== 0) throw new Error(`rclone exited ${listing.code}`);
    return JSON.parse(listing.stdout).map((d) => d.Name).filter((n) => STAMP.test(n)).sort();
  }

  // One folder for the dashboard's explorer: folders first, then files, at most LIST_MAX. A folder's
  // size is everything under it, and its modified time that of its newest file (its own when empty).
  // --fast-list fetches the whole subtree in one pCloud call.
  async function list(env, top, folder) {
    const listing = await run(config, ['lsjson', `harbor_tenant:${top}/${folder}`, '-R', '--fast-list', '--no-mimetype'], env);
    if (listing.code !== 0 && listing.code !== 3) throw new Error(`rclone exited ${listing.code}`); // 3: gone, shown as empty
    const here = [], sizes = new Map(), latest = new Map();
    for (const e of listing.code === 0 ? JSON.parse(listing.stdout) : []) {
      const slash = e.Path.indexOf('/');
      if (slash < 0) here.push(e);
      else if (!e.IsDir) {
        const top = e.Path.slice(0, slash);
        sizes.set(top, (sizes.get(top) ?? 0) + e.Size);
        // Parsed, not compared as text: ModTime offsets and fraction digits vary.
        if (!(Date.parse(latest.get(top)) >= Date.parse(e.ModTime))) latest.set(top, e.ModTime);
      }
    }
    here.sort((a, b) => b.IsDir - a.IsDir || (a.Name < b.Name ? -1 : a.Name > b.Name ? 1 : 0));
    const entries = here.slice(0, LIST_MAX).map((e) => ({ name: e.Name, dir: e.IsDir, size: e.IsDir ? sizes.get(e.Name) ?? 0 : e.Size, modified: e.IsDir ? latest.get(e.Name) ?? e.ModTime : e.ModTime }));
    return { entries, total: here.length };
  }

  const routes = {
    'POST /invalidate': async (body) => { keys.invalidate(body); return {}; },
    'POST /buckets/create': async (body) => {
      const env = cryptEnv(body);
      await ok(await run(config, ['mkdir', `harbor_tenant:${need(BUCKET, body.name, 'bucket name')}`], env));
      return {};
    },
    'POST /buckets/delete': async (body) => {
      const env = cryptEnv(body);
      await ok(await run(config, ['purge', `harbor_tenant:${need(BUCKET, body.name, 'bucket name')}`], env, 3_600_000));
      return {};
    },
    'POST /buckets/list': async (body) => list(cryptEnv(body), need(BUCKET, body.name, 'bucket name'), need(FOLDER, body.path ?? '', 'path')),
    // The trash, as the explorer shows it: deletion folders (`<stamp>`), then the bucket and path each held.
    'POST /trash/list': async (body) => list(cryptEnv(body), TRASH, need(FOLDER, body.path ?? '', 'path')),
    // Moves a trashed file or folder back where it was deleted from. What would land on an object
    // that exists again is left in the trash; `left` counts it.
    'POST /trash/restore': async (body) => {
      const env = cryptEnv(body);
      const item = need(IN_DELETION, body.path, 'path');
      // A whole deletion is restored bucket by bucket: moving it onto the storage root, which holds
      // the trash itself, is an overlapping move that rclone refuses.
      let items = [item];
      if (!item.includes('/')) {
        const buckets = await run(config, ['lsjson', `harbor_tenant:${TRASH}/${item}`, '--dirs-only'], env);
        if (buckets.code !== 0 && buckets.code !== 3) throw new Error(`rclone exited ${buckets.code}`);
        items = buckets.code === 0 ? JSON.parse(buckets.stdout).map((d) => `${item}/${d.Name}`) : [];
      }
      for (const one of items) {
        const back = one.split('/').slice(1).join('/'); // where it was: the path without the deletion folder
        const args = body.dir ? ['move', `harbor_tenant:${TRASH}/${one}`, `harbor_tenant:${back}`, '--delete-empty-src-dirs']
          : ['moveto', `harbor_tenant:${TRASH}/${one}`, `harbor_tenant:${back}`];
        const result = await run(config, [...args, '--ignore-existing'], env, 3_600_000);
        if (result.code !== 0 && result.code !== 3 && result.code !== 4) throw new Error(`rclone exited ${result.code}`);
      }
      const rest = await run(config, ['lsjson', `harbor_tenant:${TRASH}/${item}`, ...(body.dir ? ['-R', '--files-only'] : ['--stat'])], env);
      const left = rest.code !== 0 ? 0 : body.dir ? JSON.parse(rest.stdout).length : 1;
      await run(config, ['rmdirs', `harbor_tenant:${TRASH}/${item.split('/')[0]}`], env); // folders the restore emptied
      return { left };
    },
    // Deletes a trashed file or folder for good; no path empties the whole trash.
    'POST /trash/delete': async (body) => {
      const env = cryptEnv(body);
      const item = body.path ? need(IN_DELETION, body.path, 'path') : '';
      const result = item && !body.dir ? await run(config, ['deletefile', `harbor_tenant:${TRASH}/${item}`], env)
        : await run(config, ['purge', `harbor_tenant:${TRASH}${item ? `/${item}` : ''}`], env, 3_600_000);
      if (result.code !== 0 && result.code !== 3 && result.code !== 4) throw new Error(`rclone exited ${result.code}`);
      return {};
    },
    // Deletes every deletion folder older than the retention period (from the web app's scheduler).
    'POST /trash/purge': async (body) => {
      const env = cryptEnv(body);
      const cutoff = Date.now() - RETENTION_MS;
      const old = (await deletions(env)).filter((name) => stampTime(name) <= cutoff);
      for (const name of old) await ok(await run(config, ['purge', `harbor_tenant:${TRASH}/${name}`], env, 3_600_000));
      return { purged: old.length };
    },
    // Also removes multipart debris left by interrupted uploads, which would count against quota.
    'POST /usage': async (body) => {
      const env = cryptEnv(body);
      const measuredThrough = keys.ledger.boundary(body.tenant); // charges made from here on are not in this measurement
      await run(config, ['delete', 'harbor_tenant:', '--include', '.rclone_temp_*', '--min-age', '48h'], env, 3_600_000);
      const listing = await run(config, ['lsjson', 'harbor_tenant:', '--dirs-only'], env);
      // Exit code 3 is rclone's "directory not found": a tenant that has stored nothing yet. Any
      // other failure must not be recorded as an empty tenant, or it would reset their usage.
      if (listing.code !== 0 && listing.code !== 3) throw new Error(`rclone exited ${listing.code}`);
      const names = listing.code === 0 ? JSON.parse(listing.stdout).map((d) => d.Name) : [];
      const buckets = [];
      let trash = { bytes: 0, objects: 0, oldest: null };
      for (const name of names) {
        const size = JSON.parse((await ok(await run(config, ['size', `harbor_tenant:${name}`, '--json'], env, 3_600_000))).stdout);
        if (name !== TRASH) { buckets.push({ name, bytes: size.bytes, objects: size.count }); continue; }
        // The trash counts against the quota like any bucket, and is reported on its own.
        const oldest = (await deletions(env))[0];
        trash = { bytes: size.bytes, objects: size.count, oldest: oldest ? new Date(stampTime(oldest)).toISOString() : null };
      }
      return { buckets, trash, bytes: buckets.reduce((sum, b) => sum + b.bytes, trash.bytes), measuredThrough };
    },
    'POST /tenants/purge': async (body) => {
      const result = await run(config, ['purge', `${config.tenantBase}/${need(TENANT, body.tenant, 'tenant')}`], rcloneEnv(config), 3_600_000);
      if (result.code !== 0 && !/not found/i.test(result.stderr)) throw new Error(`rclone exited ${result.code}`);
      keys.invalidate({ tenant: body.tenant });
      keys.ledger.forget(body.tenant);
      return {};
    },
  };

  return http.createServer(async (req, res) => {
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    try {
      if (req.method === 'GET' && req.url === '/healthz') {
        // Healthy means rclone is up and still refuses anonymous requests.
        const probe = await fetch(`http://127.0.0.1:${config.rclonePort}/`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
        return send(probe?.status === 403 ? 200 : 503, { ok: probe?.status === 403 });
      }
      const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
      if (!tokenEquals(bearer, config.internalToken)) return send(401, { error: 'unauthorized' });
      const route = routes[`${req.method} ${req.url}`];
      if (!route) return send(404, { error: 'not found' });
      send(200, await route(await readJson(req)));
    } catch (error) {
      send(error instanceof Invalid ? 400 : 500, { error: error instanceof Invalid ? error.message : 'operation failed' });
    }
  });
}
