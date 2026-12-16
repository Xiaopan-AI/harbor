// Creates, or brings up to date, what harbr.one needs in a Stripe account: the storage product, its
// monthly price and the customer-portal settings. Safe to run again. Run once per Stripe sandbox
// and once for the live account:
//   STRIPE_SECRET_KEY=sk_... APP_URL=https://harbr.one node scripts/stripe-setup.mts
// It prints the settings to give the web app. The webhook endpoint is added separately (see docs).
import Stripe from 'stripe';

const key = process.env.STRIPE_SECRET_KEY;
if (!key || !/^(sk|rk)_/.test(key)) { console.error('Set STRIPE_SECRET_KEY to a secret or restricted key (sk_… or rk_…).'); process.exit(1); }
const appUrl = (process.env.APP_URL ?? 'https://harbr.one').replace(/\/$/, '');
const stripe = new Stripe(key);
const LOOKUP_KEY = 'harbr_storage_monthly_eur_v1';
const TAG = { app: 'harbr.one' };

// One graduated price, counted in 250 GB blocks: the first two blocks (500 GB) for €2.99 together,
// each further block €1.49. VAT is added on top (tax_behavior exclusive). A price cannot be edited
// once used, so a new pricing needs a new lookup key.
let [price] = (await stripe.prices.list({ lookup_keys: [LOOKUP_KEY], limit: 1 })).data;
if (!price) {
  const product = await stripe.products.create({ name: 'harbr.one storage', unit_label: '250 GB block', metadata: TAG,
    description: 'S3-compatible backup storage. 500 GB to start, then 250 GB at a time.',
    tax_code: process.env.STRIPE_TAX_CODE ?? 'txcd_10000000' });
  price = await stripe.prices.create({ product: product.id, currency: 'eur', recurring: { interval: 'month' }, lookup_key: LOOKUP_KEY,
    nickname: 'Monthly, per 250 GB block', billing_scheme: 'tiered', tiers_mode: 'graduated', tax_behavior: 'exclusive',
    tiers: [{ up_to: 2, flat_amount: 299, unit_amount: 0 }, { up_to: 'inf', unit_amount: 149 }], metadata: TAG });
  console.error(`Created product ${product.id} and price ${price.id}.`);
} else console.error(`Price ${price.id} already exists.`);

// The portal handles cards, invoices, billing details and cancellation at the end of the period.
// Storage changes happen in the app instead, which charges before granting more space.
const portalSettings: Stripe.BillingPortal.ConfigurationCreateParams = {
  business_profile: { headline: 'harbr.one billing' },
  default_return_url: `${appUrl}/billing`,
  features: {
    customer_update: { enabled: true, allowed_updates: ['email', 'name', 'address', 'tax_id'] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    subscription_cancel: { enabled: true, mode: 'at_period_end', proration_behavior: 'none',
      cancellation_reason: { enabled: true, options: ['too_expensive', 'missing_features', 'switched_service', 'unused', 'too_complex', 'low_quality', 'other'] } },
    subscription_update: { enabled: false },
  },
  metadata: TAG,
};
const existing = (await stripe.billingPortal.configurations.list({ active: true, limit: 100 })).data.find((c) => c.metadata?.app === TAG.app);
const portal = existing
  ? await stripe.billingPortal.configurations.update(existing.id, portalSettings)
  : await stripe.billingPortal.configurations.create(portalSettings);
console.error(`${existing ? 'Updated' : 'Created'} portal configuration ${portal.id}.`);

console.log(`STRIPE_PRICE_ID=${price.id}`);
console.log(`STRIPE_PORTAL_CONFIGURATION=${portal.id}`);
