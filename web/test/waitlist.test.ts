import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinWaitlist, listWaitlist, offboardSignups, refId } from '../src/lib/waitlist.ts';

const SITE = 'https://harbr.one';
const WL = { waitlistId: 'prj_test', apiKey: 'llk_k' };

type Call = { url: string; method: string; auth: string | null; body: Record<string, unknown> | null };

/** Answers each call with the next of `replies` (the last one repeats), recording what was sent. */
function fakeFetch(...replies: [status: number, body: unknown][]) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', auth: new Headers(init.headers).get('authorization'), body: init.body ? JSON.parse(String(init.body)) : null });
    const [status, body] = replies[Math.min(calls.length, replies.length) - 1];
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fetcher, calls };
}

const contact = (n: number, over: Record<string, unknown> = {}) => ({ object: 'contact', id: `con_${n}`, email: `P${n}@Example.com`, position: n,
  verified_at: '2026-12-20T00:00:00Z', referral: { code: `CODE${n}`, url: `https://elsewhere/?ref=CODE${n}`, count: 0 },
  created_at: `2026-12-${String(10 + (n % 10)).padStart(2, '0')}T00:00:00Z`, ...over });

test('refId: accepts a referral code, refuses anything else', () => {
  assert.equal(refId('G7VFXIYM'), 'G7VFXIYM');
  assert.equal(refId(['ABC123', 'XYZ']), 'ABC123');
  for (const bad of [undefined, null, '', 'a b', '<script>', 'x'.repeat(65), 'ABC&project=1']) assert.equal(refId(bad), undefined, String(bad));
});

test('joinWaitlist: sends project, email, referrer and IP with the key; builds the referral link on this site', async () => {
  const { fetcher, calls } = fakeFetch([201, contact(482, { referral: { code: 'MYCODE1', url: 'https://elsewhere/?ref=MYCODE1', count: 0 } })]);
  const signup = await joinWaitlist({ ...WL, email: 'p482@example.com', ref: 'FRIEND1', ip: '203.0.113.7', siteUrl: SITE }, fetcher);
  assert.deepEqual(calls, [{ url: 'https://api.getlaunchlist.com/v1/contacts', method: 'POST', auth: 'Bearer llk_k',
    body: { project: 'prj_test', email: 'p482@example.com', referred_by: 'FRIEND1', ip: '203.0.113.7' } }]);
  assert.deepEqual(signup, { email: 'p482@example.com', verified: true, place: 482, referralLink: 'https://harbr.one/?ref=MYCODE1' });
});

test('joinWaitlist: no referrer or IP means neither is sent; unconfirmed has no place yet; a repeat (200) is a signup too', async () => {
  const { fetcher, calls } = fakeFetch([200, contact(7, { verified_at: null })]);
  const signup = await joinWaitlist({ ...WL, email: 'a@example.com', siteUrl: SITE }, fetcher);
  assert.deepEqual(calls[0].body, { project: 'prj_test', email: 'a@example.com' });
  assert.deepEqual(signup, { email: 'a@example.com', verified: false, place: null, referralLink: 'https://harbr.one/?ref=CODE7' });
});

test('joinWaitlist: over the plan cap (locked: no email, no referral) still answers', async () => {
  const { fetcher } = fakeFetch([201, contact(3, { email: null, referral: null, verified_at: null, locked: true })]);
  assert.deepEqual(await joinWaitlist({ ...WL, email: 'a@example.com', siteUrl: SITE }, fetcher), { email: 'a@example.com', verified: false, place: null, referralLink: null });
});

test('joinWaitlist: an error from the waitlist is thrown, not shown as a signup', async () => {
  const { fetcher } = fakeFetch([422, { error: { code: 'submission_rejected' } }]);
  await assert.rejects(joinWaitlist({ ...WL, email: 'x@example.com', siteUrl: SITE }, fetcher), /422/);
});

test('listWaitlist: follows the cursor with the key, skips email-less signups, sorts by place', async () => {
  const first = Array.from({ length: 100 }, (_, i) => contact(i + 2));
  const second = [contact(0, { verified_at: null }), contact(500, { email: null }), contact(1, { position: null, verified_at: null, created_at: '2026-12-01T00:00:00Z' })];
  const { fetcher, calls } = fakeFetch([200, { object: 'list', data: first, has_more: true }], [200, { object: 'list', data: second, has_more: false }]);
  const list = await listWaitlist(WL, fetcher);
  assert.deepEqual(calls.map((c) => c.url), ['https://api.getlaunchlist.com/v1/contacts?project=prj_test&limit=100',
    'https://api.getlaunchlist.com/v1/contacts?project=prj_test&limit=100&starting_after=con_101']);
  assert.ok(calls.every((c) => c.auth === 'Bearer llk_k'));
  assert.equal(list.length, 102);
  assert.deepEqual(list[0], { uuid: 'con_2', email: 'p2@example.com', place: 2, verified: true, referred: 0, joinedAt: '2026-12-12T00:00:00Z' });
  // Unconfirmed people have no place even though LaunchList ranks them: they come last, oldest first.
  assert.deepEqual(list.slice(-2).map((w) => [w.uuid, w.place, w.verified]), [['con_1', null, false], ['con_0', null, false]]);
});

test('listWaitlist: a refusal is an error', async () => {
  const { fetcher } = fakeFetch([401, { error: { code: 'invalid_api_key' } }]);
  await assert.rejects(listWaitlist(WL, fetcher), /401/);
});

test('offboardSignups: one removal each, nothing for none, already-gone (404) counts as done', async () => {
  const none = fakeFetch([200, {}]);
  await offboardSignups({ ...WL, uuids: [] }, none.fetcher);
  assert.equal(none.calls.length, 0);
  const { fetcher, calls } = fakeFetch([200, { deleted: true }], [404, { error: { code: 'resource_missing' } }]);
  await offboardSignups({ ...WL, uuids: ['con_a', 'con_b'] }, fetcher);
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ['DELETE https://api.getlaunchlist.com/v1/contacts/con_a', 'DELETE https://api.getlaunchlist.com/v1/contacts/con_b']);
});

test('offboardSignups: any other failure is thrown, so the scheduler retries', async () => {
  const { fetcher } = fakeFetch([500, { error: {} }]);
  await assert.rejects(offboardSignups({ ...WL, uuids: ['con_a'] }, fetcher), /500/);
});
