// Public listener in front of rclone. It reads the access key ID without verifying the
// signature and only ever refuses requests; rclone remains the sole verifier of SigV4.
import http from 'node:http';
import { statfs } from 'node:fs/promises';
import { ACCESS_KEY_ID } from './crypto.mjs';
import { accessOf } from './keys.mjs';
import { deleteResult, parseDeleteRequest, payloadMatches } from './trash.mjs';

const MAX_CONCURRENT_PER_KEY = 32;
const COMPLETE_REPLAY_MS = 10 * 60_000;
const CONDITIONS = ['if-match', 'if-none-match', 'if-modified-since', 'if-unmodified-since',
  'x-amz-if-match-last-modified-time', 'x-amz-if-match-size']; // headers that make a delete conditional
const MAX_DELETE_BODY = 1024 * 1024; // 1,000 keys of up to 1 KB each, as S3 allows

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
// rclone's S3 router (gofakes3 routing.go, pinned with rclone) picks the operation for a request to
// an object from its query, in this order. objectRoute mirrors it, so the edge checks what rclone does.
const ELSEWHERE = ['tagging', 'accelerate', 'acl', 'analytics', 'cors', 'encryption', 'intelligent-tiering', 'inventory',
  'legal-hold', 'lifecycle', 'logging', 'metadataTable', 'metrics', 'notification', 'object-lock', 'ownershipControls', 'policy',
  'policyStatus', 'publicAccessBlock', 'replication', 'requestPayment', 'restore', 'retention', 'select', 'torrent', 'website',
  'attributes', 'location', 'delete']; // tagging, unsupported and misused sub-resources: handled or refused apart
/**
 * 'other' (a sub-resource, versioning or a version: no object data is written or deleted), 'upload'
 * (a non-empty uploadId: a part, a completion or an abort), 'uploads' (starting a multipart upload)
 * or 'object' (the object itself, whatever else the query holds); null for a bucket.
 */
export function objectRoute(url) {
  if (!/^\/[^/]+\/./.test(url.pathname)) return null;
  const q = url.searchParams;
  if (ELSEWHERE.some((name) => q.has(name))) return 'other';
  if (q.get('uploadId')) return 'upload'; // only with a value
  if (q.has('uploads')) return 'uploads';
  if (q.has('versioning') || q.has('versions') || !['', 'null', null].includes(q.get('versionId'))) return 'other';
  return 'object';
}
/** Writes object data: a whole object or a part (PUT), or a multipart completion (POST). */
export function storesObject(method, url) {
  const route = objectRoute(url);
  return method === 'PUT' ? route === 'object' || route === 'upload' : method === 'POST' && route === 'upload';
}
// Requests that would replace an existing object: a whole object PUT, and starting or completing a
// multipart upload (parts only exist inside an upload). A read-and-add key is refused if the object
// exists; a read-and-write key's completion or PUT first moves it to the trash.
export function mayReplace(method, url) {
  const route = objectRoute(url);
  return method === 'PUT' ? route === 'object' : method === 'POST' && (route === 'uploads' || route === 'upload');
}
/** A DELETE that rclone would answer by deleting the object's data. */
export const deletesObject = (method, url) => method === 'DELETE' && objectRoute(url) === 'object';
/** A DELETE that only aborts a multipart upload, which removes nothing stored. */
export const abortsUpload = (method, url) => method === 'DELETE' && objectRoute(url) === 'upload';
// What a read-and-write key's soft delete answers itself: deleting an object, and batch delete
// (POST ?delete on a bucket). Anything else is left to rclone, which deletes no data for it; a bucket
// is deleted only when empty.
export const softDeletes = (method, url) => deletesObject(method, url)
  || (method === 'POST' && url.searchParams.has('delete') && /^\/[^/]+\/?$/.test(url.pathname)
    && !ELSEWHERE.some((name) => name !== 'delete' && url.searchParams.has(name)));

/**
 * Whether rclone reads the same path the edge checked. Its S3 router decodes the raw path and strips
 * leading slashes; the edge's URL also resolves "." and ".." and keeps "%2F" encoded. Any spelling on
 * which the two differ (such as "/%2F.trash", "/b%2Fk" or "//.trash") is refused rather than interpreted.
 */
export function samePath(raw, url) {
  try {
    const upstream = `/${decodeURIComponent(raw.split('?')[0]).replace(/^\/+/, '')}`;
    // An encoded slash splits there, but not in the edge's path: never a bucket/object boundary here.
    return upstream === decodeURIComponent(url.pathname) && !raw.startsWith('//') && !/%2f/i.test(raw.split('?')[0]);
  } catch { return false; }
}

/** The bucket and object key a path-style request names, decoded; key is null for the bucket itself. null: undecodable. */
export function target(url) {
  const m = /^\/([^/]+)(?:\/(.*))?$/.exec(url.pathname); // a trailing slash still names the bucket, as objectRoute reads it
  if (!m) return null;
  try { return { bucket: decodeURIComponent(m[1]), key: m[2] ? decodeURIComponent(m[2]) : null }; } catch { return null; }
}

/** A ListBuckets answer without the trash. */
export const hideDotBuckets = (xml) => xml.replace(/<Bucket>\s*<Name>\.[\s\S]*?<\/Bucket>/g, '');

async function readBody(req, max) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > max) throw new Error('body too large'); chunks.push(chunk); }
  return Buffer.concat(chunks);
}

// pendingBytes: uploads in progress plus uploads finished since the last usage measurement.
export function decide({ method, headers, url }, id, state, pendingBytes = 0) {
  if (!id) return refuse(403, 'AccessDenied', 'Requests must be signed with a Harbor access key.');
  if (!state || state.status !== 'active') return refuse(403, 'InvalidAccessKeyId', 'The access key does not exist or has been revoked.');
  // The trash (`.trash`, trash.mjs) and any other dot folder are not buckets: S3 never reaches them.
  if (/^\/(?:\.|%2e)/i.test(url.pathname)) return refuse(404, 'NoSuchBucket', 'The specified bucket does not exist.');
  const write = ['PUT', 'POST', 'DELETE', 'PATCH'].includes(method);
  const access = accessOf(state);
  if (write && access === 'read') return refuse(403, 'AccessDenied', 'This access key is read only.');
  // Read and add: of all DELETEs only aborting an unfinished multipart upload is fine, it removes nothing stored.
  const deletes = method === 'DELETE' ? !abortsUpload(method, url) : method === 'POST' && url.searchParams.has('delete');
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
// storage: the edge's own operations on an account's storage, for soft delete and overwrite checks (trash.mjs).
export function createEdge({ keys, activity, signedByHolder, storage, upstreamPort, tempDir, minFreeBytes = 0, freeBytes }) {
  const inFlight = new Map();  // access key id -> open requests
  const probing = new Map();   // access key id -> storage operations running, counted against the same limit
  const locked = new Set();    // "tenant\nbucket/key" of objects being deleted, checked or uploaded over
  const reserved = new Map();  // tenant -> bytes of uploads in progress
  let inFlightBytes = 0; // declared size of uploads still arriving, across tenants
  const completes = new Map(); // upload -> promise of the first CompleteMultipartUpload result
  // tenant -> count of uploads that worked: a refusal confirmed after a later success is out of date.
  const storedCount = new Map();
  const stored = (tenant) => { storedCount.set(tenant, (storedCount.get(tenant) ?? 0) + 1); activity.stored(tenant); };
  freeBytes ??= async () => { const s = await statfs(tempDir); return s.bavail * s.bsize; };

  // Forwards the request unchanged (the Host header is part of the signature).
  // rewrite: a function over a small answer's body, which is then sent with its new length.
  function forward(req, res, { capture = false, keepOnDisconnect = false, maxBody = null, rewrite = null } = {}) {
    return new Promise((resolve, reject) => {
      const headers = { ...req.headers };
      delete headers.expect; // already answered by this listener
      const upstream = http.request({ host: '127.0.0.1', port: upstreamPort, method: req.method, path: req.url, headers }, (up) => {
        const result = { status: up.statusCode, headers: up.headers, body: null };
        if (rewrite && up.statusCode === 200) {
          const chunks = [];
          up.on('data', (chunk) => chunks.push(chunk));
          up.on('end', () => {
            const out = Buffer.from(rewrite(Buffer.concat(chunks).toString('utf8')));
            const { 'transfer-encoding': _, ...headers } = up.headers; // sent whole now, with its length
            if (!res.destroyed) { res.writeHead(up.statusCode, { ...headers, 'content-length': out.length }); res.end(out); }
            resolve(result);
          });
          up.on('error', reject);
          return;
        }
        if (!res.destroyed) res.writeHead(up.statusCode, up.headers);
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

  async function handle(req, res, held) {
    let url;
    try { url = new URL(req.url, 'http://edge.invalid'); } catch {
      return sendError(req, res, refuse(400, 'InvalidURI', 'The request target could not be parsed.'));
    }
    if (!samePath(req.url, url)) return sendError(req, res, refuse(400, 'InvalidURI', 'Paths with encoded or repeated slashes, or "." and ".." segments, are not supported.'));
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
    // Requests the edge handles itself before (or instead of) rclone, and only those that would
    // otherwise pass: a read-and-write key's deletes go to the trash, and so does what its upload
    // replaces; a read-and-add key may not replace anything. Each counts against the key's limit,
    // and the object stays locked, across all keys of the account, until the request is answered.
    const access = state && accessOf(state);
    const deleting = access === 'write' && softDeletes(req.method, url);
    if (state && !decide({ method: req.method, headers: req.headers, url }, id, state)
      && (deleting || (access === 'write' && mayReplace(req.method, url) && objectRoute(url) !== 'uploads') || (access === 'append' && mayReplace(req.method, url)))
      && !(req.method === 'POST' && completes.has(`${state.tenant}\n${url.pathname}\n${url.searchParams.get('uploadId')}`))) { // a retried completion replays its answer
      if ((inFlight.get(id) ?? 0) + (probing.get(id) ?? 0) >= MAX_CONCURRENT_PER_KEY) return sendError(req, res, refuse(503, 'SlowDown', 'Too many concurrent requests for this access key.'));
      probing.set(id, (probing.get(id) ?? 0) + 1);
      const unavailable = (error) => {
        console.error(`storage operation failed: ${error.message}`);
        return sendError(req, res, refuse(503, 'ServiceUnavailable', 'Harbor cannot complete this request right now. Retry shortly.'));
      };
      try {
        const where = target(url);
        if (!where) return sendError(req, res, refuse(400, 'InvalidURI', 'The object name could not be decoded.'));
        // The signature is checked before any body is waited for, so only the key's holder can hold
        // a slot open; it covers the body's declared hash, which the body is checked against after.
        let env;
        try { env = await storage.open(id, { method: req.method, rawUrl: req.url, headers: req.headers }); } catch (error) { return unavailable(error); }
        if (!env) return sendError(req, res, refuse(403, 'SignatureDoesNotMatch', 'The request signature does not match the access key.'));
        let batch = null; // a DeleteObjects request: its body is read here, as rclone never sees it
        if (deleting && req.method === 'POST') {
          if (req.headers.expect?.toLowerCase() === '100-continue') res.writeContinue();
          const body = await readBody(req, MAX_DELETE_BODY).catch(() => null);
          if (body && !payloadMatches(req.headers, body, url.searchParams.has('X-Amz-Signature'))) return sendError(req, res, refuse(400, 'XAmzContentSHA256Mismatch', 'The body does not match its signed hash.'));
          const parsed = body && parseDeleteRequest(body.toString('utf8'));
          if (!parsed) return sendError(req, res, refuse(400, 'MalformedXML', 'The delete request could not be read.'));
          batch = { body, ...parsed };
        }
        const objects = batch ? batch.keys : [where.key];
        // These names reach rclone's command line and its newline-separated file list, where a "." or
        // ".." segment would name another place and a line break would split one name in two.
        if (objects.some((k) => /[\r\n]/.test(k) || k.split('/').some((part) => part === '.' || part === '..' || part === ''))) {
          return sendError(req, res, refuse(400, 'InvalidArgument', 'Object names with line breaks, or with empty, "." or ".." path segments, are not supported.'));
        }
        const names = objects.map((k) => `${state.tenant}\n${where.bucket}/${k}`);
        if (names.some((n) => locked.has(n))) return sendError(req, res, refuse(503, 'SlowDown', 'Another request is writing this object. Retry shortly.'));
        for (const n of names) { locked.add(n); held.push(n); } // released when handle settles (safely)
        if (deleting) {
          // shortcut: ETags here are known only to the key that uploaded the object, until a restart,
          // so a condition cannot be checked faithfully; refused rather than ignored. Implement if a client needs it.
          if (CONDITIONS.some((h) => req.headers[h] !== undefined) || batch?.conditional) {
            return sendError(req, res, refuse(501, 'NotImplemented', 'Conditional deletes are not supported.'));
          }
          // Answered here, not forwarded: rclone would try to remove what is no longer there, which
          // some backends report as an error. This key's listing may show the objects until its
          // directory cache expires (15 s), as other keys' listings already can.
          // Marked for measuring even when the move fails: part of a batch may already be in the trash.
          try { await storage.toTrash(env, where.bucket, objects); } catch (error) { return unavailable(error); } finally { activity.wrote(state.tenant); }
          activity.used(id);
          if (res.destroyed) return;
          if (!batch) { res.writeHead(204); return res.end(); }
          const xml = deleteResult(objects, batch.quiet);
          res.writeHead(200, { 'content-type': 'application/xml', 'content-length': Buffer.byteLength(xml) });
          return res.end(xml);
        }
        try {
          if (await storage.exists(env, where.bucket, where.key)) {
            if (access === 'append') return sendError(req, res, refuse(403, 'AccessDenied', 'This access key can add objects but not replace them. Upload under a new name.'));
            // shortcut: if the upload is then refused (quota re-checked below) or fails, the old version
            // stays in the trash, restorable, rather than in place; move it after the upload if this matters.
            // The trash may have grown, whatever happens to the move or the upload.
            try { await storage.toTrash(env, where.bucket, [where.key]); } finally { activity.wrote(state.tenant); }
          }
        } catch (error) { return unavailable(error); }
      } finally {
        probing.set(id, probing.get(id) - 1);
        if (!probing.get(id)) probing.delete(id);
      }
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
    const rewrite = req.method === 'GET' && url.pathname === '/' ? hideDotBuckets : null; // ListBuckets
    try { done(await forward(req, res, { maxBody, rewrite })); } catch (error) {
      done(null);
      if (!res.headersSent) sendError(req, res, error?.message === 'body exceeds declared size'
        ? refuse(400, 'EntityTooLarge', 'The upload was larger than the size it declared.')
        : refuse(502, 'InternalError', 'The storage backend did not answer.'));
      else res.destroy();
    }
  }

  // A handler failure must never become an unhandled rejection: that would stop the gateway.
  // Object locks are released only when the handler has settled, which includes waiting for a
  // multipart completion that keeps running after its client went away.
  const safely = (req, res) => {
    const held = [];
    return handle(req, res, held).catch(() => {
      if (!res.headersSent) sendError(req, res, refuse(500, 'InternalError', 'The request could not be processed.'));
      else res.destroy();
    }).finally(() => { for (const n of held) locked.delete(n); });
  };
  const server = http.createServer(safely);
  server.on('checkContinue', safely); // decide before telling the client to send its body
  server.requestTimeout = 0;          // uploads and completes can legitimately take hours
  server.timeout = 0;
  return server;
}
