// Secrets are wrapped by the web app to the gateway's public key; only the gateway can unwrap.
import { constants, createCipheriv, createHash, privateDecrypt, publicEncrypt, randomBytes, timingSafeEqual } from 'node:crypto';

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' };

export const wrap = (publicKeyPem, text) => publicEncrypt({ key: publicKeyPem, ...OAEP }, Buffer.from(text, 'utf8')).toString('base64');
export const unwrap = (privateKeyPem, wrapped) => privateDecrypt({ key: privateKeyPem, ...OAEP }, Buffer.from(wrapped, 'base64')).toString('utf8');

// rclone's config "obscure" format (fixed public key; obfuscation, not encryption). Needed
// because crypt passwords supplied through RCLONE_CONFIG_* variables must be obscured.
const OBSCURE_KEY = Buffer.from('9c935b48730a554d6bfd7c63c886a92bd390198eb8128afbf4de162b8b95f638', 'hex');
export function obscure(text) {
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-ctr', OBSCURE_KEY, iv);
  return Buffer.concat([iv, cipher.update(text, 'utf8'), cipher.final()]).toString('base64url');
}

const digest = (value) => createHash('sha256').update(String(value)).digest();
export const tokenEquals = (a, b) => timingSafeEqual(digest(a), digest(b));

export const TENANT = /^u_[a-z2-7]{16}$/;
export const ACCESS_KEY_ID = /^[A-Z0-9]{12,32}$/;
export const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
