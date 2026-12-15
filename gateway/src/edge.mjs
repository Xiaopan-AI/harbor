// Public listener in front of rclone. It reads the access key ID without verifying the
// signature and only ever refuses requests; rclone remains the sole verifier of SigV4.
import http from 'node:http';
import { statfs } from 'node:fs/promises';
import { ACCESS_KEY_ID } from './crypto.mjs';

export const MAX_PRESIGN_SECONDS = 7 * 24 * 3600;
const MAX_CONCURRENT_PER_KEY = 32;
const COMPLETE_REPLAY_MS = 10 * 60_000;

export function accessKeyId(headers, url) {
  const header = /Credential=([^/,\s]+)\//.exec(headers.authorization ?? '')?.[1];
  const id = header ?? (url.searchParams.get('X-Amz-Credential') ?? '').split('/')[0];
  return ACCESS_KEY_ID.test(id) ? id : null;
}

const refuse = (status, code, message) => ({ status, code, message });

// Pure decision: returns null to let the request through, or the refusal to send.
// pendingBytes: uploads in progress plus uploads finished since the last usage measurement.
export function decide({ method, headers, url }, id, state, pendingBytes = 0) {
  if (!id) return refuse(403, 'AccessDenied', 'Requests must be signed with a Harbor access key.');
  if (!state || state.status !== 'active') return refuse(403, 'InvalidAccessKeyId', 'The access key does not exist or has been revoked.');
  const expires = url.searchParams.get('X-Amz-Expires');
  if (expires !== null && !(Number(expires) <= MAX_PRESIGN_SECONDS)) {
    return refuse(400, 'AuthorizationQueryParametersError', 'Presigned URLs may be valid for at most 7 days.');
  }
  const write = ['PUT', 'POST', 'DELETE', 'PATCH'].includes(method);
  if (write && state.readOnly) return refuse(403, 'AccessDenied', 'This access key is read only.');
  const addsData = method === 'PUT' || (method === 'POST' && !url.searchParams.has('delete'));
  // Completing a multipart upload adds nothing beyond its parts, which were already counted.
  const completes = method === 'POST' && url.searchParams.has('uploadId') && !url.searchParams.has('partNumber');
  if (addsData && (!state.writable || (!completes && pendingBytes >= state.remainingBytes))) return refuse(403, 'QuotaExceeded', 'Storage is read only: the quota is used up or the account is suspended.');
  if (method === 'PUT') {
    const length = Number(headers['x-amz-decoded-content-length'] ?? headers['content-length'] ?? 0);
    if (length > state.remainingBytes - pendingBytes) return refuse(403, 'QuotaExceeded', 'This upload would exceed the storage quota.');
  }
  return null;
}

function sendError(req, res, { status, code, message }) {
  if (res.destroyed) return;
  const body = `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${message}</Message></Error>`;
  res.writeHead(status, { 'content-type': 'application/xml', 'content-length': Buffer.byteLength(body), connection: 'close' });
  res.end(req.method === 'HEAD' ? undefined : body);
  req.resume(); // discard any body the client is still sending
}

export function createEdge({ keys, activity, upstreamPort, tempDir, minFreeBytes = 0, freeBytes }) {
  const inFlight = new Map();  // access key id -> open requests
  const reserved = new Map();  // tenant -> bytes of uploads in progress
  const completes = new Map(); // upload -> promise of the first CompleteMultipartUpload result
  freeBytes ??= async () => { const s = await statfs(tempDir); return s.bavail * s.bsize; };

  // Forwards the request unchanged (the Host header is part of the signature).
  function forward(req, res, { capture = false, keepOnDisconnect = false } = {}) {
    return new Promise((resolve, reject) => {
      const headers = { ...req.headers };
      delete headers.expect; // already answered by this listener
      const upstream = http.request({ host: '127.0.0.1', port: upstreamPort, method: req.method, path: req.url, headers }, (up) => {
        if (!res.destroyed) res.writeHead(up.statusCode, up.headers);
        const result = { status: up.statusCode, headers: up.headers, body: null };
        if (capture) { // small XML answer: keep it so a retry can be given the same outcome
          const chunks = [];
          up.on('data', (chunk) => chunks.push(chunk));
          up.on('end', () => { result.body = Buffer.concat(chunks); if (!res.destroyed) res.end(result.body); resolve(result); });
        } else {       // stream with backpressure
          up.pipe(res);
          up.on('end', () => resolve(result));
        }
        up.on('error', reject);
      });
      upstream.on('error', reject);
      req.pipe(upstream);
      if (!keepOnDisconnect) res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
    });
  }

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url, 'http://edge.invalid'); } catch {
      return sendError(req, res, refuse(400, 'InvalidURI', 'The request target could not be parsed.'));
    }
    const id = accessKeyId(req.headers, url);
    let state = null;
    if (id) {
      try { state = await keys.get(id); } catch {
        return sendError(req, res, refuse(503, 'ServiceUnavailable', 'Harbor cannot check access keys right now. Retry shortly.'));
      }
    }
    const upload = req.method === 'PUT' || req.method === 'POST';
    if (upload && minFreeBytes && await freeBytes().catch(() => Infinity) < minFreeBytes) {
      return sendError(req, res, refuse(503, 'SlowDown', 'Harbor is temporarily out of upload working space. Retry shortly.'));
    }
    // From here to the counter updates below nothing awaits: parallel requests cannot all pass
    // the checks before any of them is counted.
    const pending = (reserved.get(state?.tenant) ?? 0) + (state ? keys.unmeasured(state.tenant) : 0);
    const refusal = decide({ method: req.method, headers: req.headers, url }, id, state, pending);
    if (refusal) return sendError(req, res, refusal);
    if ((inFlight.get(id) ?? 0) >= MAX_CONCURRENT_PER_KEY) return sendError(req, res, refuse(503, 'SlowDown', 'Too many concurrent requests for this access key.'));
    if (req.headers.expect?.toLowerCase() === '100-continue') res.writeContinue();

    const length = req.method === 'PUT' ? Number(req.headers['x-amz-decoded-content-length'] ?? req.headers['content-length'] ?? 0) : 0;
    const tenant = state.tenant;
    inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
    reserved.set(tenant, (reserved.get(tenant) ?? 0) + length);
    const done = (result) => {
      inFlight.set(id, inFlight.get(id) - 1);
      if (!inFlight.get(id)) inFlight.delete(id);
      reserved.set(tenant, reserved.get(tenant) - length);
      if (!reserved.get(tenant)) reserved.delete(tenant);
      activity.used(id);
      if (result && result.status < 300 && req.method !== 'GET' && req.method !== 'HEAD') {
        activity.wrote(tenant);
        keys.uploaded(tenant, length); // counts against the tenant until the next measurement
      }
    };

    // CompleteMultipartUpload blocks while rclone pushes the object to the backend. Clients
    // retry after their read timeout; a retry must wait for the first call's real outcome
    // instead of being told "done" while the object is still in transit.
    const uploadId = url.searchParams.get('uploadId');
    if (req.method === 'POST' && uploadId && !url.searchParams.has('partNumber')) {
      const key = `${tenant}\n${url.pathname}\n${uploadId}`;
      const first = completes.get(key);
      if (first) {
        req.resume();
        try {
          const result = await first;
          res.writeHead(result.status, result.headers);
          res.end(result.body);
          return done(null);
        } catch {
          done(null);
          return sendError(req, res, refuse(500, 'InternalError', 'The upload could not be completed. Retry the upload.'));
        }
      }
      const outcome = forward(req, res, { capture: true, keepOnDisconnect: true });
      completes.set(key, outcome);
      outcome.catch(() => {}).finally(() => setTimeout(() => completes.delete(key), COMPLETE_REPLAY_MS).unref());
      try { return done(await outcome); } catch {
        done(null);
        if (!res.headersSent) sendError(req, res, refuse(502, 'InternalError', 'The storage backend did not answer.'));
        return;
      }
    }

    try { done(await forward(req, res)); } catch {
      done(null);
      if (!res.headersSent) sendError(req, res, refuse(502, 'InternalError', 'The storage backend did not answer.'));
      else res.destroy();
    }
  }

  // A handler failure must never become an unhandled rejection: that would stop the gateway.
  const safely = (req, res) => handle(req, res).catch(() => {
    if (!res.headersSent) sendError(req, res, refuse(500, 'InternalError', 'The request could not be processed.'));
    else res.destroy();
  });
  const server = http.createServer(safely);
  server.on('checkContinue', safely); // decide before telling the client to send its body
  server.requestTimeout = 0;          // uploads and completes can legitimately take hours
  server.timeout = 0;
  return server;
}
