import { FREE_BYTES, BLOCK_BYTES } from './quota.ts';

/** One group of active accounts (invite redeemed), as summed by the database. */
export type UsageGroup = { paying: boolean; accounts: number; usedBytes: number; blocks: number };
export type UsageRow = { label: string; accounts: number; usedBytes: number; allottedBytes: number; avgUsedBytes: number; avgAllottedBytes: number; usedShare: number };

const row = (label: string, accounts: number, usedBytes: number, allottedBytes: number): UsageRow => ({
  label, accounts, usedBytes, allottedBytes,
  avgUsedBytes: accounts ? Math.round(usedBytes / accounts) : 0,
  avgAllottedBytes: accounts ? Math.round(allottedBytes / accounts) : 0,
  usedShare: allottedBytes ? usedBytes / allottedBytes : 0,
});

/**
 * Storage across all active accounts, for capacity planning: what is stored against what is
 * allotted (the free 1 GB each, or the paid blocks), split by free and paying, with per-account averages.
 */
export function usageStats(groups: UsageGroup[]): UsageRow[] {
  const sum = (paying: boolean) => groups.filter((g) => g.paying === paying)
    .reduce((t, g) => ({ accounts: t.accounts + g.accounts, used: t.used + g.usedBytes, blocks: t.blocks + g.blocks }), { accounts: 0, used: 0, blocks: 0 });
  const free = sum(false), paid = sum(true);
  const freeRow = row('Free', free.accounts, free.used, free.accounts * FREE_BYTES);
  const paidRow = row('Paying', paid.accounts, paid.used, paid.blocks * BLOCK_BYTES);
  return [freeRow, paidRow, row('All', free.accounts + paid.accounts, free.used + paid.used, freeRow.allottedBytes + paidRow.allottedBytes)];
}

export const percent = (share: number) => `${(share * 100).toFixed(share > 0 && share < 0.1 ? 1 : 0)}%`;
