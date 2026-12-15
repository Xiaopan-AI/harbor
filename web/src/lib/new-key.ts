/**
 * Whether the "key created" panel, which shows the new secret, should still be on screen.
 * It goes away when the user dismisses it, and when the key is revoked: once the key has been
 * seen in the list of active keys, its absence from that list means it no longer exists.
 */
export function showNewKey(id: string, { dismissed, seen, activeIds }: { dismissed: string | null; seen: string | null; activeIds: readonly string[] }) {
  if (id === dismissed) return false;
  return !(seen === id && !activeIds.includes(id));
}
