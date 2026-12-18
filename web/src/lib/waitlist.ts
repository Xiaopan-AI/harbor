import { z } from 'zod';

/** getwaitlist.com's public signup endpoint: no key, only the waitlist ID, which we keep on the server. */
export const WAITLIST_SIGNUP_URL = 'https://api.getwaitlist.com/api/v1/signup';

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
