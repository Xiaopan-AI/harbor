// Secrets are encrypted to the gateway's public key. The web app has no way to read them back:
// a leak of this app or its database exposes no S3 secret and no storage encryption key.
import { constants, publicEncrypt } from 'node:crypto';

function publicKey(): string {
  const value = process.env.HARBOR_GATEWAY_PUBLIC_KEY ?? '';
  const pem = value.includes('-----BEGIN') ? value : Buffer.from(value, 'base64').toString('utf8');
  if (!pem.includes('PUBLIC KEY')) throw new Error('HARBOR_GATEWAY_PUBLIC_KEY is not set to a PEM public key');
  return pem;
}

export const wrap = (text: string) =>
  publicEncrypt({ key: publicKey(), padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, Buffer.from(text, 'utf8')).toString('base64');
