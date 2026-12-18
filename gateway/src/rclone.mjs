// Builds rclone invocations. Ambient RCLONE_*/HARBOR_* variables are never passed through:
// they could enable anonymous access, the remote-control API or write-back caching.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { obscure } from './crypto.mjs';

export function rcloneEnv(config, inherited = process.env) {
  const env = Object.fromEntries(Object.entries(inherited).filter(([k]) => !/^(RCLONE_|HARBOR_)/.test(k)));
  env.TMPDIR = config.tempDir;
  if (config.mode === 'pcloud') {
    env.RCLONE_CONFIG_HARBOR_PCLOUD_TYPE = 'pcloud';
    env.RCLONE_CONFIG_HARBOR_PCLOUD_TOKEN = config.pcloudToken;
    env.RCLONE_CONFIG_HARBOR_PCLOUD_HOSTNAME = config.pcloudHostname;
  }
  return env;
}

// Environment for the auth proxy, which rclone starts as a child for each new access key.
export function serveEnv(config, inherited) {
  return { ...rcloneEnv(config, inherited), HARBOR_WEB_URL: config.webUrl, HARBOR_INTERNAL_TOKEN: config.internalToken,
    HARBOR_GATEWAY_KEY: config.privateKey, HARBOR_TENANT_BASE: config.tenantBase };
}

export function serveArgs(config) {
  const args = ['serve', 's3', '--auth-proxy', fileURLToPath(new URL('./auth-proxy.mjs', import.meta.url)),
    '--config', config.rcloneConfig, `--addr=127.0.0.1:${config.rclonePort}`, '--vfs-cache-mode=off',
    '--disable-multipart-streaming=false', '--force-path-style=true', '--rc=false', '--stats=0', '--use-json-log',
    '--max-header-bytes=16384', `--temp-dir=${config.tempDir}`, `--cache-dir=${config.cacheDir}`,
    `--log-level=${config.logLevel}`, '--dir-cache-time=15s', '--poll-interval=15s', '--server-read-timeout=6h', '--server-write-timeout=6h',
    '--multipart-expiry=24h', '--multipart-max-uploads=8', '--multipart-streaming-buffer-limit=32M',
    '--multipart-streaming-buffer-total=128M', '--metadata-max-objects=10000', '--buffer-size=8M',
    `--tpslimit=${config.tpslimit}`];
  if (config.bwlimit) args.push(`--bwlimit=${config.bwlimit}`);
  return args;
}

// A one-off crypt remote named harbor_tenant: for admin operations on one tenant.
export function tenantEnv(config, tenant, passwords, inherited) {
  return { ...rcloneEnv(config, inherited), RCLONE_CONFIG_HARBOR_TENANT_TYPE: 'crypt',
    RCLONE_CONFIG_HARBOR_TENANT_REMOTE: `${config.tenantBase}/${tenant}`,
    RCLONE_CONFIG_HARBOR_TENANT_PASSWORD: obscure(passwords.password),
    RCLONE_CONFIG_HARBOR_TENANT_PASSWORD2: obscure(passwords.password2),
    RCLONE_CONFIG_HARBOR_TENANT_FILENAME_ENCRYPTION: 'standard' };
}

export function run(config, args, env, timeoutMs = 300_000) {
  return new Promise((resolve, reject) => {
    const child = spawn('rclone', [...args, '--config', config.rcloneConfig, '--retries=2', '--log-level=ERROR', `--tpslimit=${config.tpslimit}`],
      { env, stdio: ['ignore', 'pipe', 'pipe'], timeout: timeoutMs });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < 4096) stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
