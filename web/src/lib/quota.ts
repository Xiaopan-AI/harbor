// Storage entitlement and the access-key state the gateway enforces.
export const FREE_BYTES = 1000 ** 3;              // 1 GB free tier
export const BLOCK_BYTES = 250 * 1000 ** 3;       // one paid block
export const MAX_KEYS_PER_USER = 100;

/** The first block replaces the trial allowance; each further block adds another 250 GB. */
export const quotaBytes = (blocks: number) => (blocks > 0 ? blocks * BLOCK_BYTES : FREE_BYTES);

/** What a key may do. append: read and add objects, but never replace or delete them. */
export const KEY_ACCESS = { write: 'Read and write', append: 'Read and add', read: 'Read only' } as const;
export type KeyAccess = keyof typeof KEY_ACCESS;

/** read_only wins: a web app from before `access` (mid rollover) creates read-only keys with access left at its default. */
export const keyAccess = (key: { access: KeyAccess; readOnly: boolean }): KeyAccess => (key.readOnly ? 'read' : key.access);

export type KeyRow = { access: KeyAccess; readOnly: boolean; expiresAt: Date | null; revokedAt: Date | null };
export type OwnerRow = { tenant: string | null; blocks: number; usedBytes: number };
export type KeyState = { status: 'active' | 'revoked' | 'expired' | 'suspended'; access: KeyAccess; readOnly: boolean; tenant: string | null; writable: boolean; remainingBytes: number };

export function keyState(key: KeyRow, owner: OwnerRow, now = new Date()): KeyState {
  const remainingBytes = Math.max(0, quotaBytes(owner.blocks) - owner.usedBytes);
  let status: KeyState['status'] = 'active';
  if (key.revokedAt) status = 'revoked';
  else if (key.expiresAt && key.expiresAt <= now) status = 'expired';
  else if (!owner.tenant) status = 'suspended';
  // readOnly is for gateways from before `access`.
  const access = keyAccess(key);
  return { status, access, readOnly: access === 'read', tenant: owner.tenant, remainingBytes, writable: remainingBytes > 0 };
}

/** A date as YYYY-MM-DD (UTC), or `empty` when there is none. */
export const day = (d: Date | null, empty = '—') => (d ? d.toISOString().slice(0, 10) : empty);

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes, unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1).replace(/\.0$/, '')} ${units[unit]}`; // 1 GB, not 1.0 GB
}
