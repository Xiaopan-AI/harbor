import { bigint, bigserial, boolean, index, integer, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const at = (name: string) => timestamp(name, { withTimezone: true });
export type BucketUsage = { name: string; bytes: number; objects: number };

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  logtoSub: text('logto_sub').notNull().unique(),
  email: text('email'),
  // Set when an invite is redeemed: the tenant's folder and its storage encryption passwords,
  // wrapped to the gateway's public key (this app cannot read them back).
  tenant: text('tenant').unique(),
  wrappedPassword: text('wrapped_password'),
  wrappedPassword2: text('wrapped_password2'),
  blocks: integer('blocks').notNull().default(0),
  suspendedAt: at('suspended_at'),
  readOnlySince: at('read_only_since'),
  usedBytes: bigint('used_bytes', { mode: 'number' }).notNull().default(0),
  buckets: jsonb('buckets').$type<BucketUsage[]>().notNull().default([]),
  usageMeasuredAt: at('usage_measured_at'),
  usageDirty: boolean('usage_dirty').notNull().default(false),
  // Set while a measurement runs. One left behind by a stopped process marks the tenant for retry.
  usageMeasuringSince: at('usage_measuring_since'),
  // Billing, mirrored from Stripe by syncCustomer(); `blocks` above is what the account may use now.
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id'),
  subscriptionStatus: text('subscription_status'),
  subscribedBlocks: integer('subscribed_blocks').notNull().default(0),
  subscriptionStartedAt: at('subscription_started_at'),
  periodEnd: at('period_end'),
  cancelAt: at('cancel_at'),
  // A removed block stays usable until the end of the period already paid for.
  heldBlocks: integer('held_blocks').notNull().default(0),
  heldUntil: at('held_until'),
  // Raised by an admin when a request for more than the self-service limit is approved.
  maxBlocks: integer('max_blocks'),
  createdAt: at('created_at').notNull().defaultNow(),
});

/** Stripe webhook events already processed (Stripe may deliver one more than once). */
export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  receivedAt: at('received_at').notNull().defaultNow(),
});

/**
 * Block removals, recorded before Stripe is asked, so a repeated confirmation can prove the removal
 * it restores was real: the size it started from and the period whose paid blocks it keeps.
 */
export const blockRemovals = pgTable('block_removals', {
  id: uuid('id').primaryKey(), // the confirmation's operation ID
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  subscriptionId: text('subscription_id').notNull(),
  fromBlocks: integer('from_blocks').notNull(),
  keepBlocks: integer('keep_blocks').notNull(), // blocks held until the period ends
  until: at('until').notNull(),
  createdAt: at('created_at').notNull().defaultNow(),
});

/** Requests to grow past the self-service storage limit, reviewed in the admin panel. */
export const capacityRequests = pgTable('capacity_requests', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  blocks: integer('blocks').notNull(), // total blocks asked for
  note: text('note'),
  status: text('status').$type<'pending' | 'approved' | 'declined'>().notNull().default('pending'),
  createdAt: at('created_at').notNull().defaultNow(),
  decidedAt: at('decided_at'),
}, (t) => [index('capacity_requests_status_idx').on(t.status, t.createdAt)]);

export const invites = pgTable('invites', {
  code: text('code').primaryKey(),
  note: text('note'),
  createdAt: at('created_at').notNull().defaultNow(),
  redeemedBy: uuid('redeemed_by').references(() => users.id, { onDelete: 'set null' }),
  redeemedAt: at('redeemed_at'),
});

export const accessKeys = pgTable('access_keys', {
  id: text('id').primaryKey(), // the S3 access key ID
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  wrappedSecret: text('wrapped_secret').notNull(),
  readOnly: boolean('read_only').notNull().default(false),
  expiresAt: at('expires_at'),
  lastUsedAt: at('last_used_at'),
  revokedAt: at('revoked_at'),
  createdAt: at('created_at').notNull().defaultNow(),
}, (t) => [index('access_keys_user_idx').on(t.userId)]);

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id'),
  action: text('action').notNull(),
  detail: jsonb('detail'),
  at: at('at').notNull().defaultNow(),
}, (t) => [index('audit_log_user_idx').on(t.userId, t.at)]);
