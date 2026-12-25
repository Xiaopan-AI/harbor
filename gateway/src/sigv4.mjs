// Checks an S3 request's AWS Signature Version 4 against the key's secret. rclone verifies every
// request it serves; this is only for requests the edge answers itself, where a signed request
// means the key's holder sent it (a refused upload that emails the owner, say). Header and
// presigned-URL forms are both read. The payload hash is taken as signed, from
// x-amz-content-sha256, and the body is not read: a refused upload's body never arrives.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const MAX_SKEW_MS = 15 * 60 * 1000; // as S3
const hmac = (key, text) => createHmac('sha256', key).update(text).digest();
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
// RFC 3986 encoding, as SigV4 wants: encodeURIComponent leaves !'()* alone.
const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };
const amzTime = (stamp) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(stamp ?? '');
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN;
};

function parse(method, url, headers) {
  const auth = headers.authorization;
  if (auth) {
    const m = /^AWS4-HMAC-SHA256 Credential=([^,\s]+),\s*SignedHeaders=([^,\s]+),\s*Signature=([0-9a-f]{64})$/.exec(auth.trim());
    if (!m) return null;
    return { credential: m[1], signedHeaders: m[2], signature: m[3], amzDate: headers['x-amz-date'],
      payloadHash: headers['x-amz-content-sha256'], query: [...url.searchParams], expires: null };
  }
  const q = url.searchParams;
  if (q.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256' || !/^[0-9a-f]{64}$/.test(q.get('X-Amz-Signature') ?? '')) return null;
  return { credential: q.get('X-Amz-Credential'), signedHeaders: q.get('X-Amz-SignedHeaders'), signature: q.get('X-Amz-Signature'),
    amzDate: q.get('X-Amz-Date'), payloadHash: headers['x-amz-content-sha256'] ?? 'UNSIGNED-PAYLOAD',
    query: [...q].filter(([k]) => k !== 'X-Amz-Signature'), expires: Number(q.get('X-Amz-Expires')) };
}

// The path as AWS canonicalises it: each segment encoded once. Clients send it encoded already,
// some less strictly (a bare `$`), so it is decoded first.
const canonicalPath = (pathname) => pathname.split('/').map((s) => encode(decode(s))).join('/');

/**
 * True when the request is signed with `secret` and within its time limits.
 * method, rawUrl (the request target as sent), headers (Node's lower-cased header object).
 */
export function verifySigV4({ method, rawUrl, headers }, secret, now = Date.now()) {
  const url = new URL(rawUrl, 'http://x');
  const p = parse(method, url, headers);
  if (!p?.credential || !p.signedHeaders || !p.payloadHash) return false;
  const [, day, region, service, terminal, ...rest] = p.credential.split('/');
  if (terminal !== 'aws4_request' || rest.length || !day || !region || !service) return false;
  const time = amzTime(p.amzDate);
  if (Number.isNaN(time) || p.amzDate.slice(0, 8) !== day) return false;
  if (p.expires === null ? Math.abs(now - time) > MAX_SKEW_MS : !(p.expires > 0) || now > time + p.expires * 1000 || time - now > MAX_SKEW_MS) return false;

  const expected = signature({ method, url, headers, signedHeaders: p.signedHeaders, payloadHash: p.payloadHash, query: p.query, amzDate: p.amzDate, day, region, service }, secret);
  if (!expected) return false;
  const given = Buffer.from(p.signature);
  return expected.length === given.length && timingSafeEqual(Buffer.from(expected), given);
}

// The hex signature of a request, or null when a signed header is missing.
function signature({ method, url, headers, signedHeaders, payloadHash, query, amzDate, day, region, service }, secret) {
  const names = signedHeaders.split(';');
  if (!names.includes('host')) return null;
  const lines = [];
  for (const name of names) {
    const value = headers[name];
    if (value === undefined) return null;
    lines.push(`${name}:${(Array.isArray(value) ? value.join(',') : String(value)).trim().replace(/\s+/g, ' ')}\n`);
  }
  const canonicalQuery = query.map(([k, v]) => [encode(k), encode(v)])
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`).join('&');
  const canonical = [method, canonicalPath(url.pathname), canonicalQuery, lines.join(''), signedHeaders, payloadHash].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  let key = `AWS4${secret}`;
  for (const part of [day, region, service, 'aws4_request']) key = hmac(key, part);
  return hmac(key, toSign).toString('hex');
}

/** Headers that sign a body-less request (a HEAD, say) to `target` (an absolute URL) with this key. */
export function signedHeaders(method, target, accessKeyId, secret, now = Date.now()) {
  const url = new URL(target);
  const amzDate = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8), region = 'us-east-1', service = 's3', payloadHash = sha256('');
  const headers = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  const names = 'host;x-amz-content-sha256;x-amz-date';
  const sig = signature({ method, url, headers, signedHeaders: names, payloadHash, query: [...url.searchParams], amzDate, day, region, service }, secret);
  return { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${day}/${region}/${service}/aws4_request, SignedHeaders=${names}, Signature=${sig}` };
}
