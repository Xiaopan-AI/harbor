// Public listener in front of rclone. It reads the access key ID without verifying the
// signature and only ever refuses requests; rclone remains the sole verifier of SigV4.
import http from 'node:http';
import { statfs } from 'node:fs/promises';
import { ACCESS_KEY_ID } from './crypto.mjs';
import { accessOf } from './keys.mjs';

const MAX_CONCURRENT_PER_KEY = 32;
const COMPLETE_REPLAY_MS = 10 * 60_000;

// The key rclone will check, read the way it reads it: the Authorization header alone when there
// is one, with its spaces removed; the presigned query only when there is none. Reading it any
// other way would let a request be judged by one key's rules and served under another's.
export function accessKeyId(headers, url) {
  const auth = headers.authorization;
  const id = auth
    ? /^AWS4-HMAC-SHA256Credential=([^/,]+)\//.exec(auth.replace(/\s/g, ''))?.[1]
    : (url.searchParams.get('X-Amz-Credential') ?? '').split('/')[0];
  return id && ACCESS_KEY_ID.test(id) ? id : null;
}

const refuse = (status, code, message) => ({ status, code, message });
// A refusal because the upload does not fit in the space left: reported, so the owner is emailed.
const full = (message) => ({ ...refuse(403, 'QuotaExceeded', message), full: true });

// Bytes a PUT will add, for quota. Content-Length when there is one (for aws-chunked bodies it is
// slightly above the payload size, which errs on the safe side); otherwise the declared payload
// size of a chunked-transfer upload. null: a body of unknown size.
export function declaredLength(headers) {
  for (const name of ['content-length', 'x-amz-decoded-content-length']) {
    if (headers[name] !== undefined) return /^\d+$/.test(headers[name]) ? Number(headers[name]) : null;
  }
  return headers['transfer-encoding'] ? null : 0;
}
// A chunked-transfer body may not exceed its declared payload size plus aws-chunked framing
// (per-chunk signatures, the final chunk and trailers). null: no cap, Content-Length bounds it.
// A declared size of zero is capped like any other, leaving room for the framing only.
export const bodyCap = (headers, length) => (headers['content-length'] === undefined && length !== null ? Math.ceil(length * 1.02) + 4 * 1024 : null);

// Pure decision: returns null to let the request through, or the refusal to send.
// A request that stores object data: a PUT of an object or part, or a multipart completion. Paths
// are path-style (/bucket/key), so a PUT to /bucket alone creates a bucket. Query parameters other
// than the part and upload ids, or a presigned signature, name a subresource (?tagging, ?acl…).
export function storesObject(method, url) {
  if (!/^\/[^/]+\/./.test(url.pathname)) return false;
  const names = [...url.searchParams.keys()];
  if (method === 'PUT') return names.every((n) => n === 'partNumber' || n === 'uploadId' || n.startsWith('X-Amz-'));
  return method === 'POST' && url.searchParams.has('uploadId');
}

// Requests that would replace an existing object, so an append-only key must check first: a whole
// object PUT, and starting or completing a multipart upload (parts only exist inside an upload).
export function mayReplace(method, url) {
  if (!/^\/[^/]+\/./.test(url.pathname)) return false;
  if (method === 'PUT') return storesObject(method, url) && !url.searchParams.has('partNumber');
  return method === 'POST' && (url.searchParams.has('uploads') || (url.searchParams.has('uploadId') && !url.searchParams.has('partNumber')));
}

// pendingBytes: uploads in progress plus uploads finished since the last usage measurement.
export function decide({ method, headers, url }, id, state, pendingBytes = 0) {
  if (!id) return refuse(403, 'AccessDenied', 'Requests must be signed with a Harbor access key.');
  if (!state || state.status !== 'active') return refuse(403, 'InvalidAccessKeyId', 'The access key does not exist or has been revoked.');
  const write = ['PUT', 'POST', 'DELETE', 'PATCH'].includes(method);
  const access = accessOf(state);
  if (write && access === 'read') return refuse(403, 'AccessDenied', 'This access key is read only.');
  // Append-only: aborting an unfinished multipart upload is fine, it removes nothing stored.
  const deletes = method === 'DELETE' ? !url.searchParams.has('uploadId') : method === 'POST' && url.searchParams.has('delete');
  if (deletes && access === 'append') return refuse(403, 'AccessDenied', 'This access key can add objects but not delete them.');
  // The only POSTs let through are starting or completing a multipart upload and batch delete.
  // Anything else (a browser form upload to the bucket) would store data that is not counted.
  if (method === 'POST' && !['uploads', 'uploadId', 'delete'].some((name) => url.searchParams.has(name))) {
    return refuse(501, 'NotImplemented', 'Form uploads are not supported. Upload with PUT or a multipart upload instead.');
  }
  const addsData = method === 'PUT' || (method === 'POST' && !url.searchParams.has('delete'));
  // Completing a multipart upload adds nothing beyond its parts, which were already counted.
  const completes = method === 'POST' && url.searchParams.has('uploadId') && !url.searchParams.has('partNumber');
  if (addsData && (!state.writable || (!completes && pendingBytes >= state.remainingBytes))) {
    const message = 'Storage is read only: the quota is used up or the account is suspended.';
    // Not writable with space left: suspended or unpaid, which is not a full account.
    return pendingBytes >= state.remainingBytes ? full(message) : refuse(403, 'QuotaExceeded', message);
  }
  if (method === 'PUT') {
    // A server-side copy creates a full-size object from an empty request, so its size cannot
    // be checked or counted here.
    if (headers['x-amz-copy-source'] !== undefined) return refuse(501, 'NotImplemented', 'Server-side copy is not supported. Upload the object again instead.');
    const length = declaredLength(headers);
    if (length === null) return refuse(411, 'MissingContentLength', 'Uploads must declare their size (Content-Length or x-amz-decoded-content-length).');
    if (length > state.remainingBytes - pendingBytes) return full('This upload would exceed the storage quota.');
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

// signedByHolder(accessKeyId, request): whether a request the edge refuses itself was really signed
// with that key; without it no refusal is reported as "full".
// probeObject(accessKeyId, request): 'exists', 'absent' or 'unsigned', for append-only keys (keys.mjs).
export function createEdge({ keys, activity, signedByHolder, probeObject, upstreamPort, tempDir, minFreeBytes = 0, freeBytes }) {
  const inFlight = new Map();  // access key id -> open requests
  const probing = new Map();   // access key id -> object checks running, counted against the same limit
  const reserved = new Map();  // tenant -> bytes of uploads in progress
  let inFlightBytes = 0; // declared size of uploads still arriving, across tenants
  const completes = new Map(); // upload -> promise of the first CompleteMultipartUpload result
  // tenant -> count of uploads that worked: a refusal confirmed after a later success is out of date.
  const storedCount = new Map();
  const stored = (tenant) => { storedCount.set(tenant, (storedCount.get(tenant) ?? 0) + 1); activity.stored(tenant); };
  freeBytes ??= async () => { const s = await statfs(tempDir); return s.bavail * s.bsize; };

  // Forwards the request unchanged (the Host header is part of the signature).
  function forward(req, res, { capture = false, keepOnDisconnect = false, maxBody = null } = {}) {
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
      // Headers go to rclone now, not with the first body byte: a request whose signature fails is
      // refused at once, and cannot hold a slot and a quota reservation by never sending a body.
      upstream.flushHeaders();
      if (maxBody !== null) { // stop a body that outgrows what it declared; nothing is stored
        let seen = 0;
        req.on('data', (chunk) => { seen += chunk.length; if (seen > maxBody) upstream.destroy(new Error('body exceeds declared size')); });
      }
      req.pipe(upstream);
      // A request whose body never fully arrived is abandoned, whatever happens to the response.
      req.on('close', () => { if (!req.complete) upstream.destroy(new Error('client went away mid-request')); });
      if (!keepOnDisconnect) res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
    });
  }

  async function handle(req, res) {
    let url;
    try { url = new URL(req.url, 'http://edge.invalid'); } catch {
      return sendError(req, res, refuse(400, 'InvalidURI', 'The request target could not be parsed.'));
    }
    // The disk check comes before the key state is read: nothing may await between reading that
    // state and reserving quota, or a measurement acknowledged in between would pair an old
    // allowance with a cleared ledger.
    // Only a PUT brings data to the disk; completing a multipart upload frees it, so it is never
    // refused here. Uploads still arriving count against the space left: checked here, and again
    // with no await before the upload is counted, as others may have started during the lookup.
    const diskOut = refuse(503, 'SlowDown', 'Harbor is temporarily out of upload working space. Retry shortly.');
    const free = req.method === 'PUT' && minFreeBytes ? await freeBytes().catch(() => Infinity) : Infinity;
    const noRoom = () => free - inFlightBytes - (declaredLength(req.headers) ?? 0) < minFreeBytes;
    if (noRoom()) return sendError(req, res, diskOut);
    const id = accessKeyId(req.headers, url);
    let state = null;
    if (id) {
      try { state = await keys.get(id); } catch {
        return sendError(req, res, refuse(503, 'ServiceUnavailable', 'Harbor cannot check access keys right now. Retry shortly.'));
      }
    }
    // An append-only key may not replace an object. Asked only of requests that would otherwise pass.
    if (state && accessOf(state) === 'append' && mayReplace(req.method, url) && !decide({ method: req.method, headers: req.headers, url }, id, state)
      && !(req.method === 'POST' && completes.has(`${state.tenant}\n${url.pathname}\n${url.searchParams.get('uploadId')}`))) { // a retried completion replays its answer
      if ((inFlight.get(id) ?? 0) + (probing.get(id) ?? 0) >= MAX_CONCURRENT_PER_KEY) return sendError(req, res, refuse(503, 'SlowDown', 'Too many concurrent requests for this access key.'));
      probing.set(id, (probing.get(id) ?? 0) + 1);
      let found;
      try { found = await probeObject(id, { method: req.method, rawUrl: req.url, headers: req.headers }); } catch (error) {
        console.error(`object check failed: ${error.message}`);
        return sendError(req, res, refuse(503, 'ServiceUnavailable', 'Harbor cannot check this upload right now. Retry shortly.'));
      } finally {
        probing.set(id, probing.get(id) - 1);
        if (!probing.get(id)) probing.delete(id);
      }
      if (found === 'unsigned') return sendError(req, res, refuse(403, 'SignatureDoesNotMatch', 'The request signature does not match the access key.'));
      if (found === 'exists') return sendError(req, res, refuse(403, 'AccessDenied', 'This access key can add objects but not replace them. Upload under a new name.'));
      // Read the state again: nothing may await between reading it and reserving quota below.
      try { state = await keys.get(id); } catch {
        return sendError(req, res, refuse(503, 'ServiceUnavailable', 'Harbor cannot check access keys right now. Retry shortly.'));
      }
    }
    // From here to the counter updates below nothing awaits: parallel requests cannot all pass
    // the checks before any of them is counted.
    const uploadId = url.searchParams.get('uploadId');
    const uploadKey = uploadId ? `${url.pathname}\n${uploadId}` : null;
    const partNumber = req.method === 'PUT' && uploadKey ? url.searchParams.get('partNumber') : null;
    // A retried or replaced part only needs room for what it adds beyond its earlier attempt.
    const pending = (reserved.get(state?.tenant) ?? 0) + (state ? keys.ledger.pending(state.tenant) : 0)
      - (state && partNumber ? keys.ledger.partBytes(state.tenant, uploadKey, partNumber) : 0);
    const refusal = decide({ method: req.method, headers: req.headers, url }, id, state, pending);
    if (refusal) {
      sendError(req, res, refusal);
      // The edge checks only the access key ID, which anyone can copy; rclone, which checks the
      // signature, never sees a refused request. So a refusal emails the owner only when signed.
      if (refusal.full && signedByHolder) {
        const tenant = state.tenant, before = storedCount.get(tenant);
        signedByHolder(id, { method: req.method, rawUrl: req.url, headers: req.headers })
          .then((signed) => { if (signed && storedCount.get(tenant) === before) activity.full(tenant); }, (error) => console.error(`signature check failed: ${error.message}`));
      }
      return;
    }
    if ((inFlight.get(id) ?? 0) >= MAX_CONCURRENT_PER_KEY) return sendError(req, res, refuse(503, 'SlowDown', 'Too many concurrent requests for this access key.'));
    if (noRoom()) return sendError(req, res, diskOut);
    if (req.headers.expect?.toLowerCase() === '100-continue') res.writeContinue();

    const length = req.method === 'PUT' ? declaredLength(req.headers) : 0;
    const tenant = state.tenant;
    inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
    reserved.set(tenant, (reserved.get(tenant) ?? 0) + length);
    inFlightBytes += length;
    const done = (result) => {
      inFlight.set(id, inFlight.get(id) - 1);
      if (!inFlight.get(id)) inFlight.delete(id);
      reserved.set(tenant, reserved.get(tenant) - length);
      if (!reserved.get(tenant)) reserved.delete(tenant);
      inFlightBytes -= length;
      activity.used(id);
      // Any answered request on a multipart upload, a listing of its parts included, keeps it alive.
      if (result && result.status < 300 && uploadKey) keys.ledger.touchUpload(tenant, uploadKey);
      if (result && result.status < 300 && req.method !== 'GET' && req.method !== 'HEAD') {
        activity.wrote(tenant);
        // Uploads work again: an object or part stored, or a multipart upload completed. Not a
        // bucket created, a batch delete or the start of a multipart upload, which store nothing,
        // and not a completion that failed inside its 200 response.
        if (storesObject(req.method, url) && !result.body?.includes('<Error>')) stored(tenant);
        // Counted against the tenant until a storage measurement covers it.
        if (partNumber) keys.ledger.chargePart(tenant, uploadKey, partNumber, length);
        else if (req.method === 'PUT') keys.ledger.charge(tenant, length);
        else if (req.method === 'DELETE' && uploadKey) keys.ledger.finishUpload(tenant, uploadKey, false); // aborted
      }
    };

    // CompleteMultipartUpload blocks while rclone pushes the object to the backend. Clients
    // retry after their read timeout; a retry must wait for the first call's real outcome
    // instead of being told "done" while the object is still in transit.
    if (req.method === 'POST' && uploadKey && !url.searchParams.has('partNumber')) {
      const key = `${tenant}\n${uploadKey}`;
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
      try {
        const result = await outcome;
        // S3 can report a failed completion inside a 200 response.
        if (result.status < 300 && !result.body?.includes('<Error>')) {
          keys.ledger.finishUpload(tenant, uploadKey, true);
          // Late retries of a finished upload get the same answer for a while.
          setTimeout(() => completes.delete(key), COMPLETE_REPLAY_MS).unref();
        } else completes.delete(key); // a failed completion can be corrected and tried again
        return done(result);
      } catch {
        completes.delete(key);
        done(null);
        if (!res.headersSent) sendError(req, res, refuse(502, 'InternalError', 'The storage backend did not answer.'));
        return;
      }
    }

    // Only PUT bodies become stored data; the XML of a batch delete is not held to an upload size.
    const maxBody = req.method === 'PUT' ? bodyCap(req.headers, length) : null;
    try { done(await forward(req, res, { maxBody })); } catch (error) {
      done(null);
      if (!res.headersSent) sendError(req, res, error?.message === 'body exceeds declared size'
        ? refuse(400, 'EntityTooLarge', 'The upload was larger than the size it declared.')
        : refuse(502, 'InternalError', 'The storage backend did not answer.'));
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
