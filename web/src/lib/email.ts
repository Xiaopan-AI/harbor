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
  if (res.ok) return;
  const detail = (await res.text()).slice(0, 300);
  // 409 invalid_idempotent_request: Resend already took this key, for a request whose figures have
  // changed since, so the email went out. A 409 for a request with this key still in progress, or
  // any other failure, is an error: the caller keeps the email and tries again later.
  if (res.status === 409 && /"name"\s*:\s*"invalid_idempotent_request"/.test(detail)) return;
  throw new Error(`Resend send failed: ${res.status} ${detail}`);
}
