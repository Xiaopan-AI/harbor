import type Stripe from 'stripe';
import { env } from '@/lib/env';
import { stripe, syncCustomer } from '@/lib/stripe';

// Events that can change what a customer is entitled to. Everything else is acknowledged and ignored.
const RELEVANT = new Set([
  'checkout.session.completed',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed',
  'customer.subscription.pending_update_applied', 'customer.subscription.pending_update_expired',
  'invoice.paid', 'invoice.payment_failed',
]);

const customerOf = (event: Stripe.Event): string | null => {
  const object = event.data.object as { customer?: string | { id: string } | null };
  return typeof object.customer === 'string' ? object.customer : object.customer?.id ?? null;
};

export async function POST(request: Request) {
  const client = stripe();
  const secret = env().STRIPE_WEBHOOK_SECRET;
  if (!client || !secret) return new Response('Not found', { status: 404 });
  const body = await request.text(); // the signature covers the raw bytes
  let event: Stripe.Event;
  try { event = client.webhooks.constructEvent(body, request.headers.get('stripe-signature') ?? '', secret); } catch {
    return new Response('Bad signature', { status: 400 });
  }
  if (!RELEVANT.has(event.type)) return Response.json({ ignored: true });
  const customer = customerOf(event);
  if (!customer) return Response.json({ ignored: true });
  try {
    // Marks the event as handled in the same transaction as the sync, so each event takes effect
    // once, and an interrupted one is run again when Stripe retries it.
    if ((await syncCustomer(customer, { id: event.id, type: event.type })) === 'duplicate') return Response.json({ duplicate: true });
  } catch (error) {
    console.error('stripe webhook failed', event.type, event.id, error instanceof Error ? error.message : error);
    return new Response('Retry later', { status: 500 });
  }
  return Response.json({ ok: true });
}
