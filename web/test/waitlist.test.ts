import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinWaitlist, refId, WAITLIST_SIGNUP_URL } from '../src/lib/waitlist.ts';

const SITE = 'https://harbr.one';

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fetcher, calls };
}

test('refId: accepts a getwaitlist token, refuses anything else', () => {
  assert.equal(refId('4F0BTBMAB'), '4F0BTBMAB');
  assert.equal(refId(['ABC123', 'XYZ']), 'ABC123');
  for (const bad of [undefined, null, '', 'a b', '<script>', 'x'.repeat(65), 'ABC&waitlist_id=1']) assert.equal(refId(bad), undefined, String(bad));
});

test('joinWaitlist: sends the waitlist, email and the referrer\'s page address', async () => {
  const { fetcher, calls } = fakeFetch(200, { email: 'a@example.com', verified: false, priority: 482, referral_token: 'MYTOKEN1' });
  const signup = await joinWaitlist({ waitlistId: 12345, email: 'a@example.com', ref: 'FRIEND1', siteUrl: SITE }, fetcher);
  assert.equal(calls[0].url, WAITLIST_SIGNUP_URL);
  assert.deepEqual(calls[0].body, { waitlist_id: 12345, email: 'a@example.com', referral_link: 'https://harbr.one/?ref_id=FRIEND1' });
  assert.deepEqual(signup, { email: 'a@example.com', verified: false, place: 483, referralLink: 'https://harbr.one/?ref_id=MYTOKEN1' });
});

test('joinWaitlist: without a referrer the page is the home page; missing fields become null', async () => {
  const { fetcher, calls } = fakeFetch(200, { email: 'a@example.com' });
  const signup = await joinWaitlist({ waitlistId: 1, email: 'a@example.com', siteUrl: SITE }, fetcher);
  assert.equal(calls[0].body.referral_link, 'https://harbr.one/');
  assert.deepEqual(signup, { email: 'a@example.com', verified: false, place: null, referralLink: null });
});

test('joinWaitlist: priority counts the people ahead, so the first in line is place 1', async () => {
  const { fetcher } = fakeFetch(200, { email: 'a@example.com', verified: true, priority: 0 });
  assert.equal((await joinWaitlist({ waitlistId: 1, email: 'a@example.com', siteUrl: SITE }, fetcher)).place, 1);
});

test('joinWaitlist: an error from getwaitlist is thrown, not shown as a signup', async () => {
  const { fetcher } = fakeFetch(400, { error: 'bad email' });
  await assert.rejects(joinWaitlist({ waitlistId: 1, email: 'x', siteUrl: SITE }, fetcher), /400/);
});
