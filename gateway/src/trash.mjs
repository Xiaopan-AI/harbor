// Soft delete. Objects that read-and-write keys delete or overwrite are moved, not removed, into the
// account's trash: a top-level `.trash` folder inside its encrypted storage, one folder per deletion
// named by its time (`.trash/<stamp>/<bucket>/<key>`). S3 requests never reach it (a bucket name
// cannot start with a dot); only the dashboard, through the admin listener, lists, restores or
// deletes it, and the web app's scheduler purges deletions older than 30 days.
import { createHash, randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { unwrap } from './crypto.mjs';
import { run, tenantEnv } from './rclone.mjs';
import { verifySigV4 } from './sigv4.mjs';
import { credentialsOf } from './keys.mjs';

export const TRASH = '.trash';
export const STAMP = /^\d{8}T\d{9}Z-[a-z2-7]{4}$/;
export const RETENTION_MS = 30 * 24 * 3600_000;

const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
/** A deletion's folder name: its UTC time to the millisecond, sortable, plus 4 random characters. */
export const stamp = (now = Date.now()) =>
  `${new Date(now).toISOString().replace(/[-:.]/g, '')}-${[...randomBytes(4)].map((b) => B32[b & 31]).join('')}`;
/** When a deletion folder was made, or NaN. */
export const stampTime = (name) => {
  const m = STAMP.test(name) && /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z/.exec(name);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]) : NaN;
};

// rclone's exit codes for "directory not found" and "file not found".
const missing = (result) => result.code === 3 || result.code === 4;

/** Object keys of an S3 DeleteObjects body, and whether it asked for a quiet answer. null: malformed. */
export function parseDeleteRequest(xml) {
  const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
    return named ?? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  });
  // One pass, left to right, so neither can hide the other: comments go, CDATA becomes plain text.
  const text = xml.replace(/^\uFEFF?\s*<\?xml[^?]*\?>/, '')
    .replace(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>/g, (m, cdata) => (cdata === undefined ? '' : escapeXml(cdata)));
  if (/<[!?]/.test(text)) return null; // a DOCTYPE, an entity, an unterminated comment: not an S3 client's request
  if (!/^\s*<Delete[\s>]/.test(text)) return null;
  const keys = [];
  let conditional = false; // an object named with the ETag, time or size it must still have
  for (const [, object] of text.matchAll(/<Object>((?:(?!<\/?Object>)[\s\S])*)<\/Object>/g)) {
    const found = [...object.matchAll(/<Key>([^<]*)<\/Key>/g)];
    if (found.length !== 1) return null;
    keys.push(decode(found[0][1]));
    conditional ||= /<(ETag|LastModifiedTime|Size)>/.test(object);
  }
  if (!keys.length || keys.length > 1000) return null;
  return { keys, quiet: /<Quiet>\s*true\s*<\/Quiet>/i.test(text), conditional };
}

const escapeXml = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** The DeleteObjects answer: every key deleted (moved to the trash), or none listed when quiet. */
export const deleteResult = (keys, quiet) => '<?xml version="1.0" encoding="UTF-8"?><DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
  (quiet ? '' : keys.map((k) => `<Deleted><Key>${escapeXml(k)}</Key></Deleted>`).join('')) + '</DeleteResult>';

/** Whether a body the edge reads itself is the one the signature covers. */
// presigned: a presigned URL without the header signs an unsigned payload, as verifySigV4 reads it.
export function payloadMatches(headers, body, presigned = false) {
  const declared = headers['x-amz-content-sha256'] ?? (presigned ? 'UNSIGNED-PAYLOAD' : undefined);
  if (declared === 'UNSIGNED-PAYLOAD') return true; // allowed by S3 over TLS
  return /^[0-9a-f]{64}$/.test(declared ?? '') && createHash('sha256').update(body).digest('hex') === declared;
}

/**
 * The edge's own storage operations for one access key. `open` checks the request was signed by the
 * key's holder (a body the edge reads is checked against its signed hash with payloadMatches) and
 * returns the account's rclone environment; null when it was not. The secret and passwords are fetched for each
 * call and not kept.
 */
export function createStorage({ config, webUrl, token, fetchImpl = fetch, runImpl = run, now = Date.now }) {
  // S3 has no folders: as rclone does when it deletes an object, remove the folders the move emptied,
  // deepest first (rmdir refuses one that is not empty, which ends that chain).
  async function removeEmptyParents(env, bucket, keys) {
    const folders = new Set();
    for (const key of keys) for (let i = key.lastIndexOf('/'); i > 0; i = key.lastIndexOf('/', i - 1)) folders.add(key.slice(0, i));
    const done = new Set();
    for (const folder of [...folders].sort((a, b) => b.split('/').length - a.split('/').length)) {
      if ([...done].some((d) => folder.startsWith(`${d}/`) || folder === d)) continue;
      if ((await runImpl(config, ['rmdir', `harbor_tenant:${bucket}/${folder}`], env)).code !== 0) done.add(folder);
    }
  }
  // An object, in S3 terms: a file. A folder of the same name holds other objects and is not one.
  async function isObject(env, bucket, key) {
    const result = await runImpl(config, ['lsjson', '--stat', `harbor_tenant:${bucket}/${key}`], env);
    if (result.code === 0) return !JSON.parse(result.stdout).IsDir;
    if (missing(result)) return false;
    throw new Error(`rclone exited ${result.code}`);
  }
  return {
    async open(accessKeyId, request) {
      const c = await credentialsOf({ webUrl, token, fetchImpl }, accessKeyId);
      if (!c?.wrappedSecret || !verifySigV4(request, unwrap(config.privateKey, c.wrappedSecret), now())) return null;
      return tenantEnv(config, c.tenant, { password: unwrap(config.privateKey, c.wrappedPassword), password2: unwrap(config.privateKey, c.wrappedPassword2) });
    },
    // Asked of the storage itself, not of rclone's per-key directory cache, so an object another key
    // wrote a moment ago is seen too.
    exists: isObject,
    /** Moves the objects of `bucket` that exist among `keys` into one new deletion folder. */
    async toTrash(env, bucket, keys) {
      const into = `harbor_tenant:${TRASH}/${stamp(now())}/${bucket}`;
      if (keys.length === 1) {
        // moveto on a folder would move everything under it: only a file is moved.
        if (!(await isObject(env, bucket, keys[0]))) return;
        const result = await runImpl(config, ['moveto', `harbor_tenant:${bucket}/${keys[0]}`, `${into}/${keys[0]}`], env, 3_600_000);
        if (result.code !== 0 && !missing(result)) throw new Error(`rclone exited ${result.code}`);
        return removeEmptyParents(env, bucket, keys);
      }
      const list = path.join(config.tempDir, `delete-${randomBytes(8).toString('hex')}`);
      writeFileSync(list, keys.join('\n'), { mode: 0o600 });
      try {
        // Without --no-traverse rclone lists the source, so keys that do not exist are skipped, not errors.
        const result = await runImpl(config, ['move', `harbor_tenant:${bucket}`, into, '--files-from-raw', list], env, 3_600_000);
        if (result.code !== 0 && !missing(result)) throw new Error(`rclone exited ${result.code}`);
      } finally { rmSync(list, { force: true }); }
      return removeEmptyParents(env, bucket, keys);
    },
  };
}
