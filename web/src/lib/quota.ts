// Storage entitlement and the access-key state the gateway enforces.
export const FREE_BYTES = 1000 ** 3;              // 1 GB free tier
export const BLOCK_BYTES = 250 * 1000 ** 3;       // one paid block
export const MAX_KEYS_PER_USER = 100;

/** The first block replaces the trial allowance; each further block adds another 250 GB. */
export const quotaBytes = (blocks: number) => (blocks > 0 ? blocks * BLOCK_BYTES : FREE_BYTES);

export type KeyRow = { readOnly: boolean; expiresAt: Date | null; revokedAt: Date | null };
export type OwnerRow = { tenant: string | null; blocks: number; suspendedAt: Date | null; readOnlySince: Date | null; usedBytes: number };
export type KeyState = { status: 'active' | 'revoked' | 'expired' | 'suspended'; readOnly: boolean; tenant: string | null; writable: boolean; remainingBytes: number };

export function keyState(key: KeyRow, owner: OwnerRow, now = new Date()): KeyState {
  const remainingBytes = Math.max(0, quotaBytes(owner.blocks) - owner.usedBytes);
  let status: KeyState['status'] = 'active';
  if (key.revokedAt) status = 'revoked';
  else if (key.expiresAt && key.expiresAt <= now) status = 'expired';
  else if (owner.suspendedAt || !owner.tenant) status = 'suspended';
  return { status, readOnly: key.readOnly, tenant: owner.tenant, remainingBytes,
    // readOnlySince: payment lapsed past the grace period; reads and deletes still work.
    writable: remainingBytes > 0 && !owner.readOnlySince };
}

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes, unit = 0;
  while (value >= 1000 && unit < units.length - 1) { value /= 1000; unit++; }
  return `${unit === 0 ? value : value.toFixed(value >= 100 ? 0 : 1).replace(/\.0$/, '')} ${units[unit]}`; // 1 GB, not 1.0 GB
}
