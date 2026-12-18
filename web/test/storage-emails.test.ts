import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RESEND_URL, sendEmail } from '../src/lib/email.ts';
import { EMAIL_KINDS, fill, renderEmail, SAMPLE_FACTS, usageWarningStep, type EmailKind } from '../src/lib/storage-emails.ts';

const GB = 1e9, SITE = 'https://harbr.one';
const step = (usedGb: number, warned: boolean, percent: number | null = 80) => usageWarningStep({ usedBytes: usedGb * GB, quota: 100 * GB, percent, warned });

test('usage warning: sent once on passing the threshold, re-armed only 10 points below it', () => {
  assert.equal(step(79, false), null);
  assert.equal(step(80, false), 'send');
  assert.equal(step(81, true), null, 'already warned: no second email');
  assert.equal(step(79, true), null, 'a backup rotation dipping just below does not re-arm');
  assert.equal(step(70, true), null);
  assert.equal(step(69.9, true), 'rearm');
  assert.equal(step(80, false), 'send', 'after re-arming, passing it again warns again');
});

test('usage warning: turned off sends nothing and clears an outstanding warning', () => {
  assert.equal(step(95, false, null), null);
  assert.equal(step(95, true, null), 'rearm');
});

test('fill: known names are replaced, unknown ones stay visible', () => {
  assert.equal(fill('{used} of {quota}, {typo}', { used: '1 GB', quota: '2 GB' }), '1 GB of 2 GB, {typo}');
});

test('every kind renders its defaults with no placeholder left over', () => {
  for (const kind of Object.keys(EMAIL_KINDS) as EmailKind[]) {
    const email = renderEmail('a@example.com', SAMPLE_FACTS[kind], EMAIL_KINDS[kind].defaults, SITE);
    for (const part of [email.subject, email.html, email.text]) assert.doesNotMatch(part, /\{[a-z_]+\}/, kind);
    assert.match(email.html, /harbr-icon-192\.png/);
    assert.match(email.text, /This address does not receive replies/);
  }
});

test('renderEmail: values and edited wording are escaped in the HTML, links point at the site', () => {
  const copy = { ...EMAIL_KINDS.key_expiry.defaults, body: 'Hi <b>there</b>\n\nSecond {key_label}' };
  const email = renderEmail('a@example.com', { kind: 'key_expiry', label: '<script>x</script>', id: 'HBRA', expiresAt: new Date('2027-01-02T03:04:00Z') }, copy, SITE);
  assert.doesNotMatch(email.html, /<script>|<b>there/);
  assert.match(email.html, /&#60;b&#62;there/);
  assert.equal((email.html.match(/<p style/g) ?? []).length >= 2, true, 'a blank line starts a paragraph');
  assert.match(email.subject, /"<script>x<\/script>" expires on 2027-01-02/); // subjects are plain text
  assert.match(email.html, /href="https:\/\/harbr\.one\/keys"/);
  assert.match(email.text, /Create a new key: https:\/\/harbr\.one\/keys/);
});

test('renderEmail: usage emails show the figures and threshold', () => {
  const email = renderEmail('a@example.com', SAMPLE_FACTS.usage_warning, EMAIL_KINDS.usage_warning.defaults, SITE);
  assert.equal(email.subject, 'Your harbr.one storage is 82% full');
  assert.match(email.text, /412 GB of 500 GB used · 88 GB free/);
  assert.match(email.text, /passes 80%/);
});

test('sendEmail: posts to Resend with the key, sender and an idempotency key', async () => {
  let seen: { url: string; init: RequestInit } | undefined;
  const fetcher = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response('{"id":"x"}'); }) as typeof fetch;
  await sendEmail({ apiKey: 're_test', from: 'harbr.one <noreply@harbr.one>' }, { to: 'a@example.com', subject: 'S', text: 'T', html: '<p>H</p>' }, 'k1', fetcher);
  assert.equal(seen!.url, RESEND_URL);
  const headers = seen!.init.headers as Record<string, string>;
  assert.equal(headers.authorization, 'Bearer re_test');
  assert.equal(headers['idempotency-key'], 'k1');
  assert.deepEqual(JSON.parse(String(seen!.init.body)), { from: 'harbr.one <noreply@harbr.one>', to: ['a@example.com'], subject: 'S', text: 'T', html: '<p>H</p>' });
  const conflict = (name: string) => (async () => new Response(JSON.stringify({ statusCode: 409, name, message: 'm' }), { status: 409 })) as typeof fetch;
  const msg = { to: 'a', subject: 'S', text: 'T', html: 'H' };
  // The key was already used, with other figures: the email went out, so this is not an error.
  await sendEmail({ apiKey: 're_test', from: 'x' }, msg, 'k1', conflict('invalid_idempotent_request'));
  // A request with this key is still in progress: it may yet fail, so try again later.
  await assert.rejects(sendEmail({ apiKey: 're_test', from: 'x' }, msg, 'k1', conflict('concurrent_idempotent_requests')), /409/);
  const failing = (async () => new Response('bad', { status: 422 })) as typeof fetch;
  await assert.rejects(sendEmail({ apiKey: 're_test', from: 'x' }, { to: 'a', subject: 'S', text: 'T', html: 'H' }, 'k2', failing), /422/);
});

test('renderEmail: an invite shows its code and links to sign in', () => {
  const email = renderEmail('a@example.com', { kind: 'invite', code: 'K7QM-4XWZ-8D3P' }, EMAIL_KINDS.invite.defaults, SITE);
  assert.equal(email.subject, 'Your harbr.one invite is here');
  assert.match(email.html, /K7QM-4XWZ-8D3P/);
  assert.match(email.html, /href="https:\/\/harbr\.one\/"/);
  assert.match(email.text, /Invite code: K7QM-4XWZ-8D3P/);
});
