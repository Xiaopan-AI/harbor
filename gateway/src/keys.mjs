// Access-key state from the web app, cached briefly. The web app pushes invalidations
// (revocation, quota change) through the admin listener so they apply at once.
import { randomUUID } from 'node:crypto';

const PUBLIC_FIELDS = ['status', 'readOnly', 'tenant', 'writable', 'remainingBytes'];

// Bytes a tenant has uploaded that the web app's stored usage does not include yet.
//  - total/acked are cumulative: a measurement acknowledges "everything charged up to this
//    boundary", which is idempotent, so overlapping or repeated measurements cannot clear more
//    than they covered.
//  - Multipart parts sit on the gateway's disk, not in storage, until the upload completes, so a
//    storage measurement never covers them. They are held per upload and only become a normal
//    charge when the upload completes.
const UPLOAD_TTL_MS = 25 * 3600_000; // rclone expires idle multipart uploads after 24h
export function createLedger(epoch = randomUUID()) {
  const tenants = new Map(); // tenant -> { total, acked, uploads: Map(uploadKey -> { bytes, at }) }
  const entry = (tenant) => {
    if (!tenants.has(tenant)) tenants.set(tenant, { total: 0, acked: 0, uploads: new Map() });
    return tenants.get(tenant);
  };
  return {
    pending(tenant) {
      const t = tenants.get(tenant);
      if (!t) return 0;
      let parts = 0;
      for (const upload of t.uploads.values()) parts += upload.bytes;
      return t.total - t.acked + parts;
    },
    charge(tenant, bytes) { if (bytes > 0) entry(tenant).total += bytes; },
    chargePart(tenant, uploadKey, bytes) {
      const t = entry(tenant), now = Date.now();
      for (const [key, upload] of t.uploads) if (now - upload.at > UPLOAD_TTL_MS) t.uploads.delete(key);
      const upload = t.uploads.get(uploadKey) ?? { bytes: 0, at: now };
      t.uploads.set(uploadKey, { bytes: upload.bytes + bytes, at: now });
    },
    // completed: the object is now in storage and its bytes become an ordinary charge.
    finishUpload(tenant, uploadKey, completed) {
      const t = tenants.get(tenant), upload = t?.uploads.get(uploadKey);
      if (!upload) return;
      t.uploads.delete(uploadKey);
      if (completed) t.total += upload.bytes;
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

export function createKeyCache({ webUrl, token, ttlMs = 60_000, missTtlMs = 10_000, fetchImpl = fetch }) {
  const cache = new Map(); // access key id -> { state, expires }
  const ledger = createLedger();
  return {
    ledger,
    async get(accessKeyId) {
      const hit = cache.get(accessKeyId);
      if (hit && hit.expires > Date.now()) return hit.state;
      const response = await fetchImpl(`${webUrl}/api/internal/keys/${accessKeyId}`,
        { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
      if (response.status !== 200 && response.status !== 404) throw new Error(`key lookup failed (${response.status})`);
      let state = null;
      if (response.status === 200) {
        const body = await response.json();
        state = Object.fromEntries(PUBLIC_FIELDS.map((f) => [f, body[f]])); // never keep wrapped secrets
      }
      cache.set(accessKeyId, { state, expires: Date.now() + (state ? ttlMs : missTtlMs) });
      return state;
    },
    // measuredThrough: the ledger boundary of the measurement the web app has just stored.
    invalidate({ accessKeyId, tenant, measuredThrough } = {}) {
      if (tenant && measuredThrough !== undefined) ledger.acknowledge(tenant, measuredThrough);
      for (const [id, entry] of cache) {
        if (id === accessKeyId || (tenant && entry.state?.tenant === tenant)) cache.delete(id);
      }
    },
  };
}

// Batches "key was used" and "tenant wrote data" signals for the web app.
export function createActivity({ webUrl, token, intervalMs = 30_000, fetchImpl = fetch }) {
  let keys = {}, tenants = new Set();
  async function flush() {
    if (!Object.keys(keys).length && !tenants.size) return;
    const batch = { keys, tenants: [...tenants] };
    keys = {}; tenants = new Set();
    try {
      const response = await fetchImpl(`${webUrl}/api/internal/activity`, { method: 'POST', body: JSON.stringify(batch),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(10_000) });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      keys = { ...batch.keys, ...keys }; // keep for the next attempt
      for (const t of batch.tenants) tenants.add(t);
    }
  }
  const timer = setInterval(flush, intervalMs);
  timer.unref();
  return {
    used(accessKeyId) { keys[accessKeyId] = new Date().toISOString(); },
    wrote(tenant) { tenants.add(tenant); },
    flush,
    stop() { clearInterval(timer); return flush(); },
  };
}
