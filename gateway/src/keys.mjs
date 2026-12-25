// Access-key state from the web app, cached briefly. The web app pushes invalidations
// (revocation, quota change) through the admin listener so they apply at once.
import { randomUUID } from 'node:crypto';
import { unwrap } from './crypto.mjs';
import { signedHeaders, verifySigV4 } from './sigv4.mjs';

const PUBLIC_FIELDS = ['status', 'access', 'readOnly', 'tenant', 'writable', 'remainingBytes'];

/** read, append (add objects, never replace or delete them) or write. Web apps from before `access` send only readOnly. */
export const accessOf = (state) => state.access ?? (state.readOnly ? 'read' : 'write');

// Bytes a tenant has uploaded that the web app's stored usage does not include yet.
//  - total/acked are cumulative: a measurement acknowledges "everything charged up to this
//    boundary", which is idempotent, so overlapping or repeated measurements cannot clear more
//    than they covered.
//  - Multipart parts sit on the gateway's disk, not in storage, until the upload completes, so a
//    storage measurement never covers them. They are held per upload and only become a normal
//    charge when the upload completes.
const UPLOAD_TTL_MS = 25 * 3600_000; // rclone expires idle multipart uploads after 24h
export function createLedger(epoch = randomUUID()) {
  const tenants = new Map(); // tenant -> { total, acked, uploads: Map(uploadKey -> { parts: Map(number -> bytes), at }) }
  const size = (upload) => { let n = 0; for (const bytes of upload.parts.values()) n += bytes; return n; };
  // Abandoned uploads stop counting once rclone has expired them, whether or not anything else happens.
  const live = (t, now = Date.now()) => {
    for (const [key, upload] of t.uploads) if (now - upload.at > UPLOAD_TTL_MS) t.uploads.delete(key);
    return t.uploads;
  };
  const entry = (tenant) => {
    if (!tenants.has(tenant)) tenants.set(tenant, { total: 0, acked: 0, uploads: new Map() });
    return tenants.get(tenant);
  };
  return {
    pending(tenant) {
      const t = tenants.get(tenant);
      if (!t) return 0;
      let parts = 0;
      for (const upload of live(t).values()) parts += size(upload);
      return t.total - t.acked + parts;
    },
    // What a part number already counts for, so a retried or replaced part is not charged twice.
    partBytes: (tenant, uploadKey, partNumber) => tenants.get(tenant)?.uploads.get(uploadKey)?.parts.get(String(partNumber)) ?? 0,
    charge(tenant, bytes) { if (bytes > 0) entry(tenant).total += bytes; },
    chargePart(tenant, uploadKey, partNumber, bytes) {
      const t = entry(tenant), now = Date.now();
      const upload = live(t, now).get(uploadKey) ?? { parts: new Map(), at: now };
      upload.parts.set(String(partNumber), bytes); // replaces an earlier attempt at the same part
      upload.at = now;
      t.uploads.set(uploadKey, upload);
    },
    // Any request on an upload (listing its parts, say) keeps rclone from expiring it.
    touchUpload(tenant, uploadKey) { const upload = tenants.get(tenant)?.uploads.get(uploadKey); if (upload) upload.at = Date.now(); },
    // completed: the object is now in storage and its bytes become an ordinary charge.
    finishUpload(tenant, uploadKey, completed) {
      const t = tenants.get(tenant), upload = t?.uploads.get(uploadKey);
      if (!upload) return;
      t.uploads.delete(uploadKey);
      if (completed) t.total += size(upload);
    },
    // Taken when a measurement starts; charges made afterwards are not covered by it.
    boundary: (tenant) => `${epoch}:${tenants.get(tenant)?.total ?? 0}`,
    acknowledge(tenant, boundary) {
      const [from, value] = String(boundary ?? '').split(':');
      const t = tenants.get(tenant);
      if (!t || from !== epoch || !/^\d+$/.test(value ?? '')) return; // other process lifetime: ignore
      t.acked = Math.max(t.acked, Math.min(Number(value), t.total));
    },
    forget(tenant) { tenants.delete(tenant); },
  };
}

export function createKeyCache({ webUrl, token, ttlMs = 60_000, missTtlMs = 10_000, maxEntries = 10_000, fetchImpl = fetch }) {
  const cache = new Map(); // access key id -> { state, expires }
  // Anyone can make up access key IDs, so the cache must not grow with them: expired entries are
  // swept when it is full, and past that the oldest entries go.
  const remember = (accessKeyId, state) => {
    cache.delete(accessKeyId);
    if (cache.size >= maxEntries) {
      const now = Date.now();
      for (const [id, entry] of cache) if (entry.expires <= now) cache.delete(id);
      for (const id of cache.keys()) { if (cache.size < maxEntries) break; cache.delete(id); }
    }
    cache.set(accessKeyId, { state, expires: Date.now() + (state ? ttlMs : missTtlMs) });
  };
  const ledger = createLedger();
  let generation = 0; // bumped by every invalidation
  const lookup = async (accessKeyId) => {
      const response = await fetchImpl(`${webUrl}/api/internal/keys/${accessKeyId}`,
        { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      if (response.status !== 200 && response.status !== 404) throw new Error(`key lookup failed (${response.status})`);
      let state = null;
      if (response.status === 200) {
        const body = await response.json();
        state = Object.fromEntries(PUBLIC_FIELDS.map((f) => [f, body[f]])); // never keep wrapped secrets
      }
      return state;
  };
  return {
    ledger,
    get size() { return cache.size; },
    async get(accessKeyId) {
      const hit = cache.get(accessKeyId);
      if (hit && hit.expires > Date.now()) return hit.state;
      // An answer that was already on its way when an invalidation arrived may predate the
      // change (a revocation, say): it is thrown away and asked for again, never cached.
      for (let attempt = 0; ; attempt++) {
        const asked = generation;
        const state = await lookup(accessKeyId);
        if (asked === generation) {
          remember(accessKeyId, state);
          return state;
        }
        if (attempt === 2) throw new Error('key state kept changing during lookup');
      }
    },
    // measuredThrough: the ledger boundary of the measurement the web app has just stored.
    invalidate({ accessKeyId, tenant, measuredThrough } = {}) {
      generation++;
      if (tenant && measuredThrough !== undefined) ledger.acknowledge(tenant, measuredThrough);
      for (const [id, entry] of cache) {
        if (id === accessKeyId || (tenant && entry.state?.tenant === tenant)) cache.delete(id);
      }
    },
  };
}

// Batches "key was used" and "tenant wrote data" signals for the web app, and upload outcomes:
// `stored`, tenants with an upload that worked; `full`, tenants whose latest upload was refused for
// lack of space. A tenant can be in both (it worked, then was refused): the web app takes the
// success first, so it re-arms the "storage full" email before it is sent.
export function createActivity({ webUrl, token, intervalMs = 30_000, fetchImpl = fetch }) {
  let keys = {}, tenants = new Set(), stored = new Set(), full = new Set();
  async function flush() {
    if (!Object.keys(keys).length && !tenants.size && !stored.size && !full.size) return;
    const batch = { keys, tenants: [...tenants], stored: [...stored], full: [...full] };
    keys = {}; tenants = new Set(); stored = new Set(); full = new Set();
    try {
      const response = await fetchImpl(`${webUrl}/api/internal/activity`, { method: 'POST', body: JSON.stringify(batch),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      // Keep for the next attempt, which the web app also asks for when an email could not be sent.
      keys = { ...batch.keys, ...keys };
      for (const t of batch.tenants) tenants.add(t);
      // An upload that worked since the failed batch makes its refusal out of date.
      for (const t of batch.full) if (!stored.has(t)) full.add(t);
      for (const t of batch.stored) stored.add(t);
    }
  }
  const timer = setInterval(flush, intervalMs);
  timer.unref();
  return {
    used(accessKeyId) { keys[accessKeyId] = new Date().toISOString(); },
    wrote(tenant) { tenants.add(tenant); },
    full(tenant) { full.add(tenant); },
    stored(tenant) { stored.add(tenant); full.delete(tenant); },
    flush,
    stop() { clearInterval(timer); return flush(); },
  };
}

// Checks that a request the edge refused itself was signed by the key's holder, before the refusal
// is reported for an email: the edge reads only the access key ID, and anyone can copy that. The
// secret is fetched for each check and not kept. At most one check per key every `gapMs`, so
// forged refusals cannot make the gateway look secrets up without end; a real client retries.
// A key's secret, fetched for one check and not kept. null: no such key.
async function secretOf({ webUrl, token, privateKey, fetchImpl }, accessKeyId) {
  const response = await fetchImpl(`${webUrl}/api/internal/keys/${accessKeyId}`,
    { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (response.status === 404) return null;
  if (response.status !== 200) throw new Error(`key lookup failed (${response.status})`);
  const { wrappedSecret } = await response.json();
  return wrappedSecret ? unwrap(privateKey, wrappedSecret) : null;
}

export function createSignatureCheck({ webUrl, token, privateKey, gapMs = 10_000, fetchImpl = fetch, now = Date.now }) {
  const last = new Map(); // access key id -> when it was last checked
  return async (accessKeyId, request) => {
    const t = now();
    for (const [id, at] of last) if (t - at >= gapMs) last.delete(id);
    if (last.has(accessKeyId)) return false;
    last.set(accessKeyId, t);
    const secret = await secretOf({ webUrl, token, privateKey, fetchImpl }, accessKeyId).catch(() => null);
    return !!secret && verifySigV4(request, secret, now());
  };
}

// For append-only keys: whether the object a request would write already exists, asked of rclone
// with a HEAD signed by the same key. The request's own signature is checked first, so a copied
// access key ID alone cannot make the gateway look secrets up and query the storage provider.
// Returns 'unsigned', 'exists' or 'absent'; throws when it cannot tell.
// rclone answers from this key's directory cache, so an object another key wrote in the last 15 s (--dir-cache-time) can look absent.
// shortcut: that window, and two uploads of one new name at the same moment, can each let one replace through; serialise per object if that matters.
export function createObjectProbe({ webUrl, token, privateKey, upstreamPort, fetchImpl = fetch, now = Date.now }) {
  return async (accessKeyId, request) => {
    const secret = await secretOf({ webUrl, token, privateKey, fetchImpl }, accessKeyId);
    if (!secret || !verifySigV4(request, secret, now())) return 'unsigned';
    const target = `http://127.0.0.1:${upstreamPort}${new URL(request.rawUrl, 'http://x').pathname}`;
    const response = await fetchImpl(target, { method: 'HEAD', headers: signedHeaders('HEAD', target, accessKeyId, secret, now()), signal: AbortSignal.timeout(30_000) });
    if (response.status === 200) return 'exists';
    if (response.status === 404) return 'absent';
    throw new Error(`object check answered ${response.status}`);
  };
}
