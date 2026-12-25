#!/usr/bin/env node
// Harbor gateway: starts rclone's S3 server on loopback, the public edge in front of it,
// and the private admin listener for the web app.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { ConfigError, loadConfig } from './config.mjs';
import { createActivity, createKeyCache, createObjectProbe, createSignatureCheck } from './keys.mjs';
import { createEdge } from './edge.mjs';
import { createAdmin } from './admin.mjs';
import { serveArgs, serveEnv } from './rclone.mjs';

const VERSION = '0.3.1';
const DRAIN_MS = 100_000; // keep below the platform's stop grace period
const command = process.argv[2] ?? 'serve';

if (command === 'version') {
  console.log(`Harbor gateway ${VERSION}`);
} else if (command === 'healthcheck') {
  const port = Number(process.env.HARBOR_ADMIN_PORT ?? 8090);
  const response = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(4000) }).catch(() => null);
  process.exit(response?.ok ? 0 : 1);
} else if (command === 'serve') {
  process.umask(0o077);
  let config;
  try {
    config = loadConfig();
    if (spawnSync('rclone', ['version'], { stdio: 'ignore' }).status !== 0) throw new ConfigError('rclone is not installed or not on PATH');
    for (const dir of [config.tempDir, config.cacheDir]) mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Multipart spool files left by a killed rclone are never picked up again: start empty. Only
    // the contents go, as the directory itself may be a mount point.
    for (const entry of readdirSync(config.tempDir)) rmSync(path.join(config.tempDir, entry), { recursive: true, force: true });
  } catch (error) {
    console.error(error instanceof ConfigError ? `Harbor configuration error: ${error.message}` : 'Harbor startup failed: check volume paths and permissions');
    process.exit(2);
  }
  const rclone = spawn('rclone', serveArgs(config), { env: serveEnv(config), stdio: 'inherit' });
  const keys = createKeyCache({ webUrl: config.webUrl, token: config.internalToken });
  const activity = createActivity({ webUrl: config.webUrl, token: config.internalToken });
  const signedByHolder = createSignatureCheck({ webUrl: config.webUrl, token: config.internalToken, privateKey: config.privateKey });
  const probeObject = createObjectProbe({ webUrl: config.webUrl, token: config.internalToken, privateKey: config.privateKey, upstreamPort: config.rclonePort });
  const edge = createEdge({ keys, activity, signedByHolder, probeObject, upstreamPort: config.rclonePort, tempDir: config.tempDir, minFreeBytes: config.minFreeBytes });
  const admin = createAdmin({ config, keys });
  edge.listen(config.port, '0.0.0.0');
  admin.listen(config.adminPort, '0.0.0.0');
  console.error(`Harbor gateway ${VERSION}: S3 on :${config.port}, admin on :${config.adminPort}`);

  let stopping = false;
  const stop = (signal) => {
    if (stopping) return;
    stopping = true;
    // Stop accepting, let requests in flight finish (bounded), then stop rclone.
    const finish = () => activity.stop().finally(() => rclone.kill(signal));
    const limit = setTimeout(finish, DRAIN_MS);
    admin.close();
    edge.close(() => { clearTimeout(limit); finish(); });
    edge.closeIdleConnections();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
  // Send the last activity first, or tenants that wrote just before a crash are not re-measured.
  rclone.on('exit', (code) => activity.stop().finally(() => process.exit(stopping ? 0 : (code ?? 1))));
} else {
  console.error('Usage: node src/main.mjs [serve|healthcheck|version]');
  process.exit(2);
}
