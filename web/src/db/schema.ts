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
  usedBytes: bigint('used_bytes', { mode: 'number' }).notNull().default(0),
  buckets: jsonb('buckets').$type<BucketUsage[]>().notNull().default([]),
  // The trash (what read-and-write keys deleted or replaced), as last measured: part of usedBytes.
  // trashOldestAt: when its oldest deletion was made; the scheduler purges deletions 30 days old.
  trashBytes: bigint('trash_bytes', { mode: 'number' }).notNull().default(0),
  trashOldestAt: at('trash_oldest_at'),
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
  // Storage emails. A warning when usage passes usageWarnPercent (null: never), sent again only after
  // usage has dropped 10 points below it. A "full" email on a refused upload, sent again only after
  // an upload has worked since, and at most once a day. *WarnedAt is when one was claimed, and names
  // it to Resend; *Pending stays true until it is sent, and the scheduler sends it again until then.
  usageWarnPercent: integer('usage_warn_percent').default(80),
  usageWarnedAt: at('usage_warned_at'),
  usageWarnPending: boolean('usage_warn_pending').notNull().default(false),
  fullArmed: boolean('full_armed').notNull().default(true),
  fullWarnedAt: at('full_warned_at'),
  fullPending: boolean('full_pending').notNull().default(false),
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
  // Sent to someone from the waitlist: their address (one invite each), their waitlist signup,
  // and the invite email, pending until Resend takes it. Then they are taken off the waitlist.
  email: text('email').unique(),
  waitlistUuid: text('waitlist_uuid'),
  emailPending: boolean('email_pending').notNull().default(false),
  emailedAt: at('emailed_at'),
  offboardedAt: at('offboarded_at'),
});

export const accessKeys = pgTable('access_keys', {
  id: text('id').primaryKey(), // the S3 access key ID
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  wrappedSecret: text('wrapped_secret').notNull(),
  // read, append (add objects, never replace or delete them) or write (deletes and replaces go to
  // the trash). See KEY_ACCESS.
  access: text('access').$type<'read' | 'append' | 'write'>().notNull().default('write'),
  // shortcut: kept for the rolling update: written as access = 'read', and true wins over access (keyAccess),
  // since a web app from before `access` sets only this. Drop both in the next release.
  readOnly: boolean('read_only').notNull().default(false),
  expiresAt: at('expires_at'),
  lastUsedAt: at('last_used_at'),
  // The "expires soon" email: claimed at expiryWarnedAt, pending until Resend takes it. The scheduler
  // sends pending ones again, so a failure or a restart mid-send does not lose it.
  expiryWarnedAt: at('expiry_warned_at'),
  expiryPending: boolean('expiry_pending').notNull().default(false),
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

/** Wording of the automatic emails, edited in the admin panel; a kind without a row uses the defaults in code. */
export const emailTemplates = pgTable('email_templates', {
  kind: text('kind').primaryKey(), // a key of EMAIL_KINDS
  subject: text('subject').notNull(),
  heading: text('heading').notNull(),
  body: text('body').notNull(),
  button: text('button').notNull(),
  footer: text('footer').notNull(),
  updatedAt: at('updated_at').notNull().defaultNow(),
});
