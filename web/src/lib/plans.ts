// Paid plans: pure rules shared by the billing pages, the Stripe sync and the admin panel.
// Storage is sold in 250 GB blocks. The first purchase is two blocks (500 GB); each further block
// adds 250 GB. Prices exclude VAT, which Stripe adds at checkout.

export const MIN_PAID_BLOCKS = 2;
/** Accounts can grow to this many blocks (1 TB) on their own; beyond it they ask for a review. */
export const SELF_SERVICE_MAX_BLOCKS = 4;
export const WITHDRAWAL_DAYS = 14;

export const FIRST_STEP_CENTS = 299; // two blocks
export const BLOCK_CENTS = 149;      // each further block

/** Monthly price in euro cents, before VAT, for a subscription of this many blocks. */
export const monthlyCents = (blocks: number) =>
  blocks < MIN_PAID_BLOCKS ? 0 : FIRST_STEP_CENTS + (blocks - MIN_PAID_BLOCKS) * BLOCK_CENTS;

export const formatEuros = (cents: number) => `€${(cents / 100).toFixed(2)}`;

/** Stripe statuses in which the customer keeps their paid storage. past_due: Stripe is still retrying. */
export const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

export type Entitlement = { status: string | null; quantity: number; heldBlocks: number; heldUntil: Date | null };

/**
 * Blocks the account may use now. A removed block stays usable until the end of the period the
 * customer already paid for (heldBlocks/heldUntil); after that only the subscribed quantity counts.
 */
export function entitledBlocks(e: Entitlement, now = new Date()): number {
  if (!e.status || !LIVE_STATUSES.has(e.status)) return 0;
  const held = e.heldUntil && e.heldUntil > now ? e.heldBlocks : 0;
  return Math.max(e.quantity, held);
}

/**
 * The hold a sync keeps: the stored one, if it belongs to this subscription and has not run out, or the
 * largest removal recorded for this subscription's current period, whichever keeps more. A removal is
 * recorded and committed before Stripe is changed, so its hold survives a crash that rolls back the
 * stored one after Stripe applied the lower quantity.
 */
export function syncedHold(
  stored: { blocks: number; until: Date | null; sameSubscription: boolean },
  recorded: { keepBlocks: number | null; periodEnd: Date | null },
  now = new Date(),
): { heldBlocks: number; heldUntil: Date | null } {
  const kept = stored.sameSubscription && stored.until && stored.until > now ? stored.blocks : 0;
  const fromRecord = recorded.periodEnd && recorded.periodEnd > now ? recorded.keepBlocks ?? 0 : 0;
  if (fromRecord > kept) return { heldBlocks: fromRecord, heldUntil: recorded.periodEnd };
  return kept > 0 ? { heldBlocks: kept, heldUntil: stored.until } : { heldBlocks: 0, heldUntil: null };
}

export const maxBlocksFor = (override: number | null) => Math.max(override ?? 0, SELF_SERVICE_MAX_BLOCKS);

export const withinWithdrawal = (startedAt: Date | null, now = new Date()) =>
  !!startedAt && now.getTime() - startedAt.getTime() < WITHDRAWAL_DAYS * 86_400_000;

export type PaidInvoice = {
  id: string;
  /** What the customer paid, VAT included, in cents. */
  amountPaid: number;
  /** Already credited back after payment, in cents. */
  credited: number;
  /** Service periods (unix seconds) and their pre-tax amounts. */
  lines: { amount: number; start: number; end: number }[];
};

export type RefundMode = 'unused' | 'period';
export type RefundLine = { invoiceId: string; cents: number };

/**
 * What to refund when a subscription ends early.
 * - unused: the share of each paid amount that covers time after `endedAt` (pro rata per second),
 *   which is what an EU consumer withdrawing within 14 days is owed.
 * - period: everything paid for service periods that have not ended yet.
 * VAT is refunded in the same proportion, because the share is taken of the amount paid.
 * `endedAt` is when the service stopped (the cancellation time once cancelled), so a retry computes
 * the same target, and anything already credited on an invoice counts towards it: repeating a
 * refund never pays out twice.
 */
export function refundPlan(invoices: PaidInvoice[], mode: RefundMode, endedAt = new Date()): RefundLine[] {
  const t = endedAt.getTime() / 1000;
  const plan: RefundLine[] = [];
  for (const invoice of invoices) {
    const available = invoice.amountPaid - invoice.credited;
    const lines = invoice.lines.filter((l) => l.amount > 0 && l.end > l.start);
    const total = lines.reduce((sum, l) => sum + l.amount, 0);
    if (available <= 0 || total <= 0) continue;
    const covered = lines.reduce((sum, l) => {
      if (l.end <= t) return sum; // that period is over
      const share = mode === 'period' ? 1 : Math.min(1, (l.end - Math.max(t, l.start)) / (l.end - l.start));
      return sum + l.amount * share;
    }, 0);
    const target = Math.floor((invoice.amountPaid * covered) / total);
    const cents = Math.min(available, target - invoice.credited);
    if (cents > 0) plan.push({ invoiceId: invoice.id, cents });
  }
  return plan;
}

export const planTotal = (plan: RefundLine[]) => plan.reduce((sum, l) => sum + l.cents, 0);

/**
 * What confirming "add a block, making `target`" does, given Stripe's current quantity:
 * done (a repeat of a change already made), changed (the plan moved since the price was shown),
 * over_limit, free (re-adding a block removed earlier this period, which is already paid for)
 * or charge.
 */
export function addBlockStep(s: { quantity: number; pending: boolean; target: number; held: { blocks: number; until: Date | null }; maxBlocks: number | null }, now = new Date()) {
  if (s.quantity >= s.target && !s.pending) return 'done';
  const blocks = s.quantity + 1;
  if (blocks !== s.target) return 'changed';
  if (Math.max(blocks, s.held.blocks) > maxBlocksFor(s.maxBlocks)) return 'over_limit';
  return s.held.until && s.held.until > now && s.held.blocks >= blocks ? 'free' : 'charge';
}

/** What confirming "remove a block, from `from`" does, given Stripe's current quantity. */
export function removeBlockStep(quantity: number, from: number) {
  if (quantity === from - 1) return 'done'; // this removal already went through
  if (quantity !== from) return 'changed';
  return quantity <= MIN_PAID_BLOCKS ? 'too_small' : 'remove';
}
