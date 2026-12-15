// Identifiers and secrets. Shapes must match the patterns the gateway accepts (gateway/src/crypto.mjs).
import { randomBytes, randomInt } from 'node:crypto';

const BASE32_LOWER = 'abcdefghijklmnopqrstuvwxyz234567';
const BASE32_UPPER = BASE32_LOWER.toUpperCase();
const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const pick = (alphabet: string, length: number) =>
  Array.from({ length }, () => alphabet[randomInt(alphabet.length)]).join('');

/** Folder name of a tenant in the storage account. Never derived from email or login id. */
export const newTenantId = () => `u_${pick(BASE32_LOWER, 16)}`;
export const newAccessKeyId = () => `HBR${pick(BASE32_UPPER, 17)}`;
/** About 238 bits; shown to the user once and stored only wrapped to the gateway's key. */
export const newSecretAccessKey = () => pick(BASE62, 40);
export const newCryptPassword = () => randomBytes(32).toString('base64url');
export const newInviteCode = () => `${pick(BASE32_UPPER, 4)}-${pick(BASE32_UPPER, 4)}-${pick(BASE32_UPPER, 4)}`;

export const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const RESERVED = [/^xn--/, /^sthree-/, /^amzn-s3-demo-/, /-s3alias$/, /--ol-s3$/, /--x-s3$/, /--table-s3$/];
export const isBucketName = (name: string) => BUCKET_NAME.test(name) && !RESERVED.some((r) => r.test(name));
