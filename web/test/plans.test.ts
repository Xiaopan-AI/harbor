import test from 'node:test';
import assert from 'node:assert/strict';
import { addBlockStep, entitledBlocks, maxBlocksFor, removeBlockStep, syncedHold, monthlyCents, planTotal, refundPlan, withinWithdrawal, type PaidInvoice } from '../src/lib/plans.ts';

const day = 86_400;
const at = (s: number) => new Date(s * 1000);

test('prices: €2.99 for 500 GB, then €1.49 per 250 GB block', () => {
  assert.equal(monthlyCents(0), 0);
  assert.equal(monthlyCents(2), 299);
  assert.equal(monthlyCents(3), 448);
  assert.equal(monthlyCents(4), 597);
});

test('entitlement follows the subscription status and keeps removed blocks until the paid period ends', () => {
  const now = new Date('2026-12-16T00:00:00Z');
  const later = new Date('2026-12-31T00:00:00Z');
  assert.equal(entitledBlocks({ status: 'active', quantity: 3, heldBlocks: 0, heldUntil: null }, now), 3);
  assert.equal(entitledBlocks({ status: 'past_due', quantity: 3, heldBlocks: 0, heldUntil: null }, now), 3);
  for (const status of ['unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused', null])
    assert.equal(entitledBlocks({ status, quantity: 3, heldBlocks: 4, heldUntil: later }, now), 0, String(status));
  assert.equal(entitledBlocks({ status: 'active', quantity: 2, heldBlocks: 4, heldUntil: later }, now), 4);
  assert.equal(entitledBlocks({ status: 'active', quantity: 2, heldBlocks: 4, heldUntil: now }, now), 2);
});

test('self-service limit is 1 TB unless an admin raised it', () => {
  assert.equal(maxBlocksFor(null), 4);
  assert.equal(maxBlocksFor(8), 8);
  assert.equal(maxBlocksFor(2), 4);
});

test('withdrawal window is 14 days from the start of the subscription', () => {
  const start = new Date('2026-12-01T00:00:00Z');
  assert.equal(withinWithdrawal(start, new Date('2026-12-14T23:59:00Z')), true);
  assert.equal(withinWithdrawal(start, new Date('2026-12-15T00:00:00Z')), false);
  assert.equal(withinWithdrawal(null), false);
});

test('unused-time refund is the unused share of what was paid, VAT included', () => {
  const start = 1_800_000_000;
  const first: PaidInvoice = { id: 'in_1', amountPaid: 375, credited: 0, lines: [{ amount: 299, start, end: start + 30 * day }] };
  // A block added 10 days in, prorated for the remaining 20 days.
  const added: PaidInvoice = { id: 'in_2', amountPaid: 125, credited: 0, lines: [{ amount: 99, start: start + 10 * day, end: start + 30 * day }] };
  const plan = refundPlan([first, added], 'unused', at(start + 12 * day));
  assert.deepEqual(plan, [{ invoiceId: 'in_1', cents: 225 }, { invoiceId: 'in_2', cents: 112 }]); // 18/30 and 18/20
  assert.equal(planTotal(plan), 337);
});

test('earlier credits count towards the refund, and finished periods are skipped', () => {
  const start = 1_800_000_000;
  const partly: PaidInvoice = { id: 'in_1', amountPaid: 375, credited: 300, lines: [{ amount: 299, start, end: start + 30 * day }] };
  const old: PaidInvoice = { id: 'in_0', amountPaid: 375, credited: 0, lines: [{ amount: 299, start: start - 30 * day, end: start }] };
  const free: PaidInvoice = { id: 'in_3', amountPaid: 0, credited: 0, lines: [{ amount: 0, start, end: start + 30 * day }] };
  // 29/30 of 375 is 362; 300 of it was already credited.
  assert.deepEqual(refundPlan([partly, old, free], 'unused', at(start + day)), [{ invoiceId: 'in_1', cents: 62 }]);
});

test('repeating a refund pays nothing more', () => {
  const start = 1_800_000_000;
  const invoice: PaidInvoice = { id: 'in_1', amountPaid: 375, credited: 0, lines: [{ amount: 299, start, end: start + 30 * day }] };
  const ended = at(start + 12 * day);
  assert.deepEqual(refundPlan([invoice], 'unused', ended), [{ invoiceId: 'in_1', cents: 225 }]);
  assert.deepEqual(refundPlan([{ ...invoice, credited: 225 }], 'unused', ended), []);
  // A refund cut short half way only completes the rest.
  assert.deepEqual(refundPlan([{ ...invoice, credited: 100 }], 'unused', ended), [{ invoiceId: 'in_1', cents: 125 }]);
});

test('period refund returns everything paid for the current period', () => {
  const start = 1_800_000_000;
  const invoice: PaidInvoice = { id: 'in_1', amountPaid: 375, credited: 0, lines: [{ amount: 299, start, end: start + 30 * day }] };
  assert.deepEqual(refundPlan([invoice], 'period', at(start + 29 * day)), [{ invoiceId: 'in_1', cents: 375 }]);
});

test('syncedHold: a recorded removal restores a hold that was rolled back', () => {
  const now = new Date('2026-12-16T00:00:00Z'), end = new Date('2027-01-01T00:00:00Z'), past = new Date('2026-12-01T00:00:00Z');
  const none = { blocks: 0, until: null, sameSubscription: true };
  // Crash after Stripe applied 4 -> 3: the stored hold rolled back, the record survived.
  assert.deepEqual(syncedHold(none, { keepBlocks: 4, periodEnd: end }, now), { heldBlocks: 4, heldUntil: end });
  // The stored hold is kept when it is larger, and when there is no record.
  assert.deepEqual(syncedHold({ blocks: 5, until: end, sameSubscription: true }, { keepBlocks: 4, periodEnd: end }, now), { heldBlocks: 5, heldUntil: end });
  assert.deepEqual(syncedHold({ blocks: 5, until: end, sameSubscription: true }, { keepBlocks: null, periodEnd: end }, now), { heldBlocks: 5, heldUntil: end });
  // A stored hold from another subscription or a past period is dropped.
  assert.deepEqual(syncedHold({ blocks: 5, until: end, sameSubscription: false }, { keepBlocks: null, periodEnd: end }, now), { heldBlocks: 0, heldUntil: null });
  assert.deepEqual(syncedHold({ blocks: 5, until: past, sameSubscription: true }, { keepBlocks: null, periodEnd: end }, now), { heldBlocks: 0, heldUntil: null });
  // No current period (no subscription): nothing is held.
  assert.deepEqual(syncedHold(none, { keepBlocks: 4, periodEnd: null }, now), { heldBlocks: 0, heldUntil: null });
  // A record whose removal never reached Stripe holds what is still paid for, so storage is unchanged.
  const held = syncedHold(none, { keepBlocks: 4, periodEnd: end }, now);
  assert.equal(entitledBlocks({ status: 'active', quantity: 4, ...held }, now), 4);
});

test('adding a block: repeats, stale prices, the limit, and blocks already paid for', () => {
  const now = new Date('2026-12-15T00:00:00Z'), later = new Date('2027-01-01T00:00:00Z'), earlier = new Date('2026-12-01T00:00:00Z');
  const step = (over: Partial<Parameters<typeof addBlockStep>[0]>) =>
    addBlockStep({ quantity: 2, pending: false, target: 3, held: { blocks: 0, until: null }, maxBlocks: null, ...over }, now);
  assert.equal(step({}), 'charge');
  assert.equal(step({ quantity: 3 }), 'done');                 // a repeat after the change went through
  assert.equal(step({ quantity: 3, pending: true }), 'changed'); // the earlier change still waits for payment
  assert.equal(step({ quantity: 1 }), 'changed');              // the plan moved since the price was shown
  assert.equal(step({ quantity: 4, target: 5 }), 'over_limit');
  assert.equal(step({ quantity: 4, target: 5, maxBlocks: 8 }), 'charge');
  assert.equal(step({ held: { blocks: 3, until: later } }), 'free');   // removed earlier this period
  assert.equal(step({ held: { blocks: 3, until: earlier } }), 'charge'); // that period is over
  assert.equal(step({ held: { blocks: 2, until: later } }), 'charge');   // fewer held than wanted
  assert.equal(step({ quantity: 3, target: 4, held: { blocks: 5, until: later } }), 'over_limit'); // the hold counts toward the limit
});

test('removing a block: repeats, stale forms, and the smallest paid plan', () => {
  assert.equal(removeBlockStep(3, 3), 'remove');
  assert.equal(removeBlockStep(2, 3), 'done');
  assert.equal(removeBlockStep(4, 3), 'changed');
  assert.equal(removeBlockStep(1, 3), 'changed');
  assert.equal(removeBlockStep(2, 2), 'too_small');
});
