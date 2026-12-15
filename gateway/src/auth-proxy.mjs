#!/usr/bin/env node
// rclone --auth-proxy program. stdin: {"user": "<access key id>", "client_ip": "..."}.
// stdout: the tenant's crypt remote plus the secret rclone uses to verify the SigV4 signature.
import { readFileSync } from 'node:fs';
import { ACCESS_KEY_ID, TENANT, unwrap } from './crypto.mjs';

const fail = (message) => { process.stderr.write(`${message}\n`); process.exit(1); };
try {
  const { user } = JSON.parse(readFileSync(0, 'utf8'));
  if (!ACCESS_KEY_ID.test(user ?? '')) fail('malformed access key id');
  const { HARBOR_WEB_URL: web, HARBOR_INTERNAL_TOKEN: token, HARBOR_GATEWAY_KEY: pem, HARBOR_TENANT_BASE: base } = process.env;
  const response = await fetch(`${web}/api/internal/keys/${user}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) fail(`key lookup refused (${response.status})`);
  const key = await response.json();
  if (key.status !== 'active' || !TENANT.test(key.tenant ?? '')) fail('key is not active');
  process.stdout.write(JSON.stringify({
    type: 'crypt', remote: `${base}/${key.tenant}`, filename_encryption: 'standard',
    password: unwrap(pem, key.wrappedPassword), password2: unwrap(pem, key.wrappedPassword2),
    _obscure: 'password,password2', _root: '', _secret_access_key: unwrap(pem, key.wrappedSecret),
  }));
} catch {
  fail('key lookup failed');
}
