/** resend.com's send endpoint; called with fetch, so there is no SDK to keep up to date. */
export const RESEND_URL = 'https://api.resend.com/emails';

/** text is the plain version for clients that do not show HTML. */
export type Email = { to: string; subject: string; text: string; html: string };

/**
 * Sends an email, HTML with its plain-text version. `idempotencyKey` names this one message, so a
 * retry after a timeout cannot send it twice (Resend keeps keys for 24 hours).
 */
export async function sendEmail(
  { apiKey, from }: { apiKey: string; from: string },
  email: Email, idempotencyKey: string, fetcher: typeof fetch = fetch,
): Promise<void> {
  const res = await fetcher(RESEND_URL, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
    body: JSON.stringify({ from, to: [email.to], subject: email.subject, text: email.text, html: email.html }),
    signal: AbortSignal.timeout(10_000),
  });
  // 409: Resend already has a request with this key (sent, or being sent), so this one is a repeat.
  if (res.status === 409) return;
  if (!res.ok) throw new Error(`Resend send failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}
