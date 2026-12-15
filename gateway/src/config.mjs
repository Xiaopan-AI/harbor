// Fail-closed environment parsing. Error messages never contain secret values.
import { readFileSync } from 'node:fs';
import { createPrivateKey } from 'node:crypto';
import { isAbsolute } from 'node:path';

export class ConfigError extends Error {}

const DEFAULTS = {
  STORAGE_MODE: 'pcloud', PCLOUD_HOSTNAME: 'api.pcloud.com', ROOT: 'Harbor', REMOTE: 'storage',
  RCLONE_CONFIG_FILE: '/config/rclone/rclone.conf', PORT: '8080', ADMIN_PORT: '8090',
  TEMP_DIR: '/data/tmp', CACHE_DIR: '/data/cache', LOG_LEVEL: 'NOTICE', TPSLIMIT: '10', BWLIMIT: '',
  MIN_FREE_DISK_MB: '2048', WEB_URL: '',
};
const SECRETS = ['INTERNAL_TOKEN', 'PCLOUD_TOKEN', 'GATEWAY_KEY'];
const SECRET_LIMIT = 1024 * 1024;

function secret(env, name) {
  const key = `HARBOR_${name}`;
  let value = env[key] ?? '';
  const file = env[`${key}_FILE`] ?? '';
  if (value && file) throw new ConfigError(`Set only one of ${key} and ${key}_FILE`);
  if (file) {
    try { value = readFileSync(file, 'utf8').replace(/\r?\n$/, ''); } catch { throw new ConfigError(`Cannot read ${key}_FILE`); }
  }
  if (Buffer.byteLength(value) > SECRET_LIMIT) throw new ConfigError(`${key} exceeds the size limit`);
  return value;
}

function checked(value, pattern, name) {
  if (!new RegExp(`^(?:${pattern})$`).test(value)) throw new ConfigError(`Invalid HARBOR_${name}; see docs/configuration.md`);
  return value;
}

export function loadConfig(env = process.env) {
  const known = new Set([...Object.keys(DEFAULTS), ...SECRETS.flatMap((s) => [s, `${s}_FILE`])].map((k) => `HARBOR_${k}`));
  for (const key of Object.keys(env)) {
    if (key.startsWith('HARBOR_') && !known.has(key)) throw new ConfigError('Unknown HARBOR_ option; see docs/configuration.md');
  }
  const v = Object.fromEntries(Object.entries(DEFAULTS).map(([k, d]) => [k, env[`HARBOR_${k}`] ?? d]));

  const internalToken = secret(env, 'INTERNAL_TOKEN');
  if (internalToken.length < 32) throw new ConfigError('HARBOR_INTERNAL_TOKEN is required (32+ characters)');
  let webUrl;
  try { webUrl = new URL(v.WEB_URL); if (!/^https?:$/.test(webUrl.protocol)) throw 0; } catch { throw new ConfigError('HARBOR_WEB_URL must be an http(s) URL'); }
  // PEM, or base64 of the PEM for platforms that mangle multi-line variables.
  let privateKey = secret(env, 'GATEWAY_KEY');
  if (privateKey && !privateKey.includes('-----BEGIN')) privateKey = Buffer.from(privateKey, 'base64').toString('utf8');
  try { createPrivateKey(privateKey); } catch { throw new ConfigError('HARBOR_GATEWAY_KEY (or _FILE) must hold an RSA private key in PEM form'); }

  const root = v.ROOT;
  if (!root || root.startsWith('/') || /[\x00-\x1f\x7f:\\]/.test(root) || root.split('/').some((p) => ['', '.', '..'].includes(p))) {
    throw new ConfigError('HARBOR_ROOT must be a nonempty relative folder without traversal');
  }
  const mode = checked(v.STORAGE_MODE, 'pcloud|config', 'STORAGE_MODE');
  let pcloudToken = '', remote = 'harbor_pcloud', rcloneConfig = '/dev/null';
  if (mode === 'pcloud') {
    try {
      const parsed = JSON.parse(secret(env, 'PCLOUD_TOKEN'));
      if (typeof parsed.access_token !== 'string' || !parsed.access_token.trim()) throw 0;
      if ((parsed.token_type ?? 'bearer').toLowerCase() !== 'bearer') throw 0;
      pcloudToken = JSON.stringify(parsed);
    } catch { throw new ConfigError("HARBOR_PCLOUD_TOKEN must be rclone's OAuth token JSON with an access_token"); }
    checked(v.PCLOUD_HOSTNAME, 'api\\.pcloud\\.com|eapi\\.pcloud\\.com', 'PCLOUD_HOSTNAME');
  } else {
    remote = checked(v.REMOTE, '[A-Za-z][A-Za-z0-9_]{0,62}', 'REMOTE');
    rcloneConfig = v.RCLONE_CONFIG_FILE;
    try {
      if (!new RegExp(`^\\[${remote}\\]\\s*$`, 'm').test(readFileSync(rcloneConfig, 'utf8'))) throw 0;
    } catch { throw new ConfigError('Cannot load rclone configuration or selected HARBOR_REMOTE'); }
  }
  const port = (name) => {
    const n = Number(checked(v[name], '[0-9]{1,5}', name));
    if (n < 1 || n > 65535) throw new ConfigError(`HARBOR_${name} must be between 1 and 65535`);
    return n;
  };
  checked(v.LOG_LEVEL, 'ERROR|NOTICE|INFO', 'LOG_LEVEL');
  checked(v.TPSLIMIT, '[1-9][0-9]{0,6}', 'TPSLIMIT');
  if (v.BWLIMIT) checked(v.BWLIMIT, '[1-9][0-9]*[KMG]?', 'BWLIMIT');
  checked(v.MIN_FREE_DISK_MB, '[0-9]{1,9}', 'MIN_FREE_DISK_MB');
  for (const name of ['TEMP_DIR', 'CACHE_DIR']) {
    if (!isAbsolute(v[name]) || /[\x00-\x1f]/.test(v[name])) throw new ConfigError(`HARBOR_${name} must be an absolute filesystem path`);
  }
  return Object.freeze({
    internalToken, webUrl: webUrl.href.replace(/\/$/, ''), privateKey,
    mode, pcloudToken, pcloudHostname: v.PCLOUD_HOSTNAME, remote, rcloneConfig, root,
    tenantBase: `${remote}:${root}`, port: port('PORT'), adminPort: port('ADMIN_PORT'), rclonePort: 8081,
    tempDir: v.TEMP_DIR, cacheDir: v.CACHE_DIR, logLevel: v.LOG_LEVEL, tpslimit: v.TPSLIMIT, bwlimit: v.BWLIMIT,
    minFreeBytes: Number(v.MIN_FREE_DISK_MB) * 1024 * 1024,
  });
}
