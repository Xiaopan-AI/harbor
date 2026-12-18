import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinWaitlist, listWaitlist, offboardSignups, refId, WAITLIST_SIGNUP_URL } from '../src/lib/waitlist.ts';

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

const row = (n: number, over: Record<string, unknown> = {}) => ({ uuid: `u${n}`, email: `P${n}@Example.com`, priority: n, verified: true,
  amount_referred: 0, created_at: `2026-12-${String(10 + (n % 10)).padStart(2, '0')}T00:00:00Z`, removed_date: null, ...over });

test('listWaitlist: reads every page with the API key, skips offboarded and phone-only signups, sorts by place', async () => {
  const pages = [Array.from({ length: 100 }, (_, i) => row(i + 2)), [row(0, { verified: false, priority: null }), row(1, { removed_date: '2026-12-01' }), row(500, { email: null }), row(102, { verified: 'true' })]];
  const seen: { url: string; key: string | null }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    seen.push({ url, key: new Headers(init.headers).get('api-key') });
    const body = pages[seen.length - 1];
    return new Response(JSON.stringify(seen.length === 2 ? { signups: body } : body), { status: 200 });
  }) as typeof fetch;
  const list = await listWaitlist({ waitlistId: 42, apiKey: 'k' }, fetcher);
  assert.deepEqual(seen.map((s) => s.url), ['https://api.getwaitlist.com/api/v1/signup/waitlist/42?offset=0&limit=100', 'https://api.getwaitlist.com/api/v1/signup/waitlist/42?offset=100&limit=100']);
  assert.ok(seen.every((s) => s.key === 'k'));
  assert.equal(list.length, 102);
  assert.deepEqual(list[0], { uuid: 'u2', email: 'p2@example.com', place: 3, verified: true, referred: 0, joinedAt: '2026-12-12T00:00:00Z' });
  assert.equal(list.at(-2)!.uuid, 'u102');
  assert.equal(list.at(-2)!.verified, true, 'a "true" string counts');
  assert.deepEqual(list.at(-1), { uuid: 'u0', email: 'p0@example.com', place: null, verified: false, referred: 0, joinedAt: '2026-12-10T00:00:00Z' });
});

test('listWaitlist: a refusal is an error', async () => {
  const fetcher = (async () => new Response('{"error":"bad key"}', { status: 401 })) as typeof fetch;
  await assert.rejects(listWaitlist({ waitlistId: 42, apiKey: 'k' }, fetcher), /401/);
});

test('offboardSignups: one PATCH for all, nothing for none', async () => {
  const { fetcher, calls } = fakeFetch(200, []);
  await offboardSignups({ waitlistId: 42, apiKey: 'k', uuids: [] }, fetcher);
  assert.equal(calls.length, 0);
  await offboardSignups({ waitlistId: 42, apiKey: 'k', uuids: ['a', 'b'] }, fetcher);
  assert.deepEqual(calls, [{ url: WAITLIST_SIGNUP_URL, body: { waitlist_id: 42, offboard_request: true, signups: [{ uuid: 'a' }, { uuid: 'b' }] } }]);
});
