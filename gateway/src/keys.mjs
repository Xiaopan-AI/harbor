// Access-key state from the web app, cached briefly. The web app pushes invalidations
// (revocation, quota change) through the admin listener so they apply at once.
const PUBLIC_FIELDS = ['status', 'readOnly', 'tenant', 'writable', 'remainingBytes'];

export function createKeyCache({ webUrl, token, ttlMs = 60_000, missTtlMs = 10_000, fetchImpl = fetch }) {
  const cache = new Map(); // access key id -> { state, expires }
  // Bytes uploaded per tenant since the web app last measured it. Kept per tenant, not per key or
  // cache entry, so switching keys or a cache refresh cannot hand the same allowance out twice.
  const unmeasured = new Map();
  return {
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
    unmeasured: (tenant) => unmeasured.get(tenant) ?? 0,
    uploaded(tenant, bytes) { if (bytes > 0) unmeasured.set(tenant, (unmeasured.get(tenant) ?? 0) + bytes); },
    forget(tenant) { unmeasured.delete(tenant); },
    // measuredBytes: how much of the tenant's unmeasured total a new measurement now covers (the
    // total when that measurement began). Uploads that finished later stay counted.
    invalidate({ accessKeyId, tenant, measuredBytes } = {}) {
      if (tenant && Number.isFinite(measuredBytes) && measuredBytes > 0) {
        const left = (unmeasured.get(tenant) ?? 0) - measuredBytes;
        if (left > 0) unmeasured.set(tenant, left); else unmeasured.delete(tenant);
      }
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
