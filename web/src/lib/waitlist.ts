import { z } from 'zod';

const WAITLIST_API = 'https://api.getwaitlist.com/api/v1';
/** getwaitlist.com's public signup endpoint: no key, only the waitlist ID, which we keep on the server. */
export const WAITLIST_SIGNUP_URL = `${WAITLIST_API}/signup`;

export type WaitlistSignup = {
  email: string;
  /** False until the person clicks the link getwaitlist emails them. */
  verified: boolean;
  /** Place in line, from 1; null until the email is confirmed. Each friend who joins with the referral link moves it up. */
  place: number | null;
  /** This site's address with the person's ?ref_id=, for them to share. */
  referralLink: string | null;
};

/** A referral token from ?ref_id=, or undefined when it is missing or not one getwaitlist could have made. */
export function refId(raw: string | string[] | undefined | null): string | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && /^[A-Za-z0-9]{1,64}$/.test(value) ? value : undefined;
}

const Signup = z.object({
  email: z.string(),
  verified: z.boolean().nullish(),
  priority: z.number().int().nullish(),
  referral_token: z.string().nullish(),
});

/**
 * Adds an email to the waitlist, or returns its signup if it is already there (getwaitlist answers
 * a repeat with the existing signup, so entering an email again shows its place in line).
 * `ref` is the referrer's token: getwaitlist reads it from the ?ref_id= of the page address we send.
 */
export async function joinWaitlist(
  { waitlistId, email, ref, siteUrl }: { waitlistId: number; email: string; ref?: string; siteUrl: string },
  fetcher: typeof fetch = fetch,
): Promise<WaitlistSignup> {
  const page = ref ? `${siteUrl}/?ref_id=${ref}` : `${siteUrl}/`;
  const res = await fetcher(WAITLIST_SIGNUP_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ waitlist_id: waitlistId, email, referral_link: page }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`getwaitlist signup failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const signup = Signup.parse(await res.json());
  return {
    email: signup.email,
    verified: signup.verified ?? false,
    // getwaitlist's priority counts the signups ahead, from 0, so the first in line is place 1.
    place: typeof signup.priority === 'number' ? signup.priority + 1 : null,
    referralLink: signup.referral_token ? `${siteUrl}/?ref_id=${signup.referral_token}` : null,
  };
}

/** Someone still waiting, as the admin page lists them. */
export type WaitingSignup = {
  uuid: string;
  email: string;
  /** Place in line, from 1; null until the email is confirmed. */
  place: number | null;
  verified: boolean;
  /** How many people joined with their referral link. */
  referred: number;
  joinedAt: string | null;
};

const Listed = z.object({
  uuid: z.string(),
  email: z.string().nullish(),
  priority: z.number().int().nullish(),
  verified: z.union([z.boolean(), z.string()]).nullish(),
  amount_referred: z.number().int().nullish(),
  created_at: z.string().nullish(),
  removed_date: z.string().nullish(),
});
// getwaitlist's docs do not show the list's envelope: a bare array, or one under `signups`/`data`.
const ListPage = z.union([z.array(Listed), z.object({ signups: z.array(Listed) }).transform((o) => o.signups),
  z.object({ data: z.array(Listed) }).transform((o) => o.data)]);

const PAGE = 100, MAX_PAGES = 50;

/**
 * Everyone still waiting (not offboarded), first in line first: the authenticated list endpoint, a
 * page at a time. Signups without an email (phone only) are left out, as we can only email.
 */
export async function listWaitlist(
  { waitlistId, apiKey }: { waitlistId: number; apiKey: string },
  fetcher: typeof fetch = fetch,
): Promise<WaitingSignup[]> {
  const all: WaitingSignup[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetcher(`${WAITLIST_API}/signup/waitlist/${waitlistId}?offset=${page * PAGE}&limit=${PAGE}`,
      { headers: { 'api-key': apiKey }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`getwaitlist list failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
    const rows = ListPage.parse(await res.json());
    for (const r of rows) {
      if (r.removed_date || !r.email) continue;
      all.push({ uuid: r.uuid, email: r.email.trim().toLowerCase(), place: typeof r.priority === 'number' ? r.priority + 1 : null,
        verified: r.verified === true || r.verified === 'true', referred: r.amount_referred ?? 0, joinedAt: r.created_at ?? null });
    }
    if (rows.length < PAGE) break;
  }
  // Confirmed signups by place; unconfirmed ones (no place) after them, oldest first.
  return all.sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || (a.joinedAt ?? '').localeCompare(b.joinedAt ?? ''));
}

/** Takes people off the waitlist ("offboards" them), so everyone behind moves up. getwaitlist cannot undo this. */
export async function offboardSignups(
  { waitlistId, apiKey, uuids }: { waitlistId: number; apiKey: string; uuids: string[] },
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!uuids.length) return;
  const res = await fetcher(WAITLIST_SIGNUP_URL, {
    method: 'PATCH',
    headers: { 'api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ waitlist_id: waitlistId, offboard_request: true, signups: uuids.map((uuid) => ({ uuid })) }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`getwaitlist offboard failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
}
