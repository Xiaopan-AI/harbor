import { z } from 'zod';

// The waitlist provider, LaunchList (getlaunchlist.com). Everything that knows about it lives in this
// file, so the provider can be swapped here alone; the app only ever calls it "the waitlist".
const API = 'https://api.getlaunchlist.com/v1';

/** The project (`prj_…`) and a server API key with the contacts read, write and delete scopes. */
export type WaitlistConfig = { waitlistId: string; apiKey: string };

export type WaitlistSignup = {
  email: string;
  /** False until the person clicks the link the waitlist emails them. */
  verified: boolean;
  /** Place in line, from 1; null until the email is confirmed. Each friend who joins with the referral link moves it up. */
  place: number | null;
  /** This site's address with the person's ?ref=, for them to share. */
  referralLink: string | null;
};

/** A referral code from ?ref=, or undefined when it is missing or not one the waitlist could have made. */
export function refId(raw: string | string[] | undefined | null): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && /^[A-Za-z0-9]{1,64}$/.test(value) ? value : undefined;
}

const Contact = z.object({
  id: z.string(),
  // Null for a phone-only signup, or while the account is over its plan's contact cap.
  email: z.string().nullish(),
  position: z.number().int().nullish(),
  verified_at: z.string().nullish(),
  referral: z.object({ code: z.string().nullish(), count: z.number().int().nullish() }).nullish(),
  created_at: z.string().nullish(),
});
type Contact = z.infer<typeof Contact>;

// LaunchList ranks people before they confirm; we show a place only once they have, as the form promises.
const place = (c: Contact) => (c.verified_at && typeof c.position === 'number' ? c.position : null);

const call = (path: string, apiKey: string, init: RequestInit = {}, fetcher: typeof fetch = fetch) =>
  fetcher(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', ...init.headers } });

async function failed(what: string, res: Response): Promise<never> {
  throw new Error(`waitlist ${what} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}

/**
 * Adds an email to the waitlist, or returns its signup if it is already there (a repeat answers with
 * the existing signup, and re-sends the confirmation link to someone who has not confirmed yet).
 * `ref` is the referrer's code; `ip` is the visitor's, so the provider's per-IP fraud checks see
 * each person rather than this server.
 */
export async function joinWaitlist(
  { waitlistId, apiKey, email, ref, ip, siteUrl }: WaitlistConfig & { email: string; ref?: string; ip?: string; siteUrl: string },
  fetcher: typeof fetch = fetch,
): Promise<WaitlistSignup> {
  const res = await call('/contacts', apiKey, {
    method: 'POST',
    body: JSON.stringify({ project: waitlistId, email, ...(ref && { referred_by: ref }), ...(ip && { ip }) }),
    signal: AbortSignal.timeout(10_000),
  }, fetcher);
  if (!res.ok) await failed('signup', res);
  const c = Contact.parse(await res.json());
  return {
    email,
    verified: Boolean(c.verified_at),
    place: place(c),
    referralLink: c.referral?.code ? `${siteUrl}/?ref=${encodeURIComponent(c.referral.code)}` : null,
  };
}

/** Someone still waiting, as the admin page lists them. */
export type WaitingSignup = {
  /** The provider's id for the signup. */
  uuid: string;
  email: string;
  /** Place in line, from 1; null until the email is confirmed. */
  place: number | null;
  verified: boolean;
  /** How many people joined with their referral link. */
  referred: number;
  joinedAt: string | null;
};

const ListPage = z.object({ data: z.array(Contact), has_more: z.boolean() });
const PAGE = 100, MAX_PAGES = 50;

/**
 * Everyone still waiting, first in line first: the contact list, a page at a time. Removed people
 * are not listed. Signups without an email (phone only, or hidden over the plan's cap) are left
 * out, as we can only email.
 */
export async function listWaitlist({ waitlistId, apiKey }: WaitlistConfig, fetcher: typeof fetch = fetch): Promise<WaitingSignup[]> {
  const all: WaitingSignup[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ project: waitlistId, limit: String(PAGE), ...(after && { starting_after: after }) });
    const res = await call(`/contacts?${q}`, apiKey, { signal: AbortSignal.timeout(15_000) }, fetcher);
    if (!res.ok) await failed('list', res);
    const { data, has_more } = ListPage.parse(await res.json());
    for (const c of data) {
      if (!c.email) continue;
      all.push({ uuid: c.id, email: c.email.trim().toLowerCase(), place: place(c), verified: Boolean(c.verified_at),
        referred: c.referral?.count ?? 0, joinedAt: c.created_at ?? null });
    }
    if (!has_more || !data.length) break;
    after = data.at(-1)!.id;
  }
  // Confirmed signups by place; unconfirmed ones (no place) after them, oldest first.
  return all.sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || (a.joinedAt ?? '').localeCompare(b.joinedAt ?? ''));
}

/**
 * Takes people off the waitlist, so everyone behind moves up: one removal each. Someone already
 * gone (404) counts as done, so a retry after a partial failure finishes the rest.
 */
export async function offboardSignups(
  { apiKey, uuids }: WaitlistConfig & { uuids: string[] },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  for (const id of uuids) {
    const res = await call(`/contacts/${encodeURIComponent(id)}`, apiKey, { method: 'DELETE', signal: AbortSignal.timeout(15_000) }, fetcher);
    if (!res.ok && res.status !== 404) await failed('removal', res);
  }
}
