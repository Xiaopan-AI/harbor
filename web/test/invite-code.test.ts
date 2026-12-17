import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newInviteCode } from '../src/lib/ids.ts';
import { editInviteCode, normalizeInviteCode } from '../src/lib/invite-code.ts';

test('normalizeInviteCode: every way of writing a code gives the stored one', () => {
  for (const text of ['ABCD-EFGH-JK27', 'abcdefghjk27', 'ABCD EFGH JK27', '  abcd-efgh-jk27\n', 'ABCDEFGH-JK27', 'ABCD–EFGH—JK27',
    'A-B-C-D-E-F-G-H-J-K-2-7', 'ＡＢＣＤ－ＥＦＧＨ－ＪＫ２７', 'Your code: ABCD-EFGH-JK27. Enjoy!', 'code abcdefghjk27']) {
    assert.equal(normalizeInviteCode(text), 'ABCD-EFGH-JK27', text);
  }
  const code = newInviteCode();
  assert.equal(normalizeInviteCode(code), code);
  assert.equal(normalizeInviteCode(code.replaceAll('-', '').toLowerCase()), code);
});

test('normalizeInviteCode: a code that is too short or too long is not turned into a valid one', () => {
  assert.equal(normalizeInviteCode(''), '');
  assert.equal(normalizeInviteCode('ABCD-EFGH-JK2'), 'ABCD-EFGH-JK2');
  assert.equal(normalizeInviteCode('ABCDEFGHJK27X'), 'ABCD-EFGH-JK27-X');
  assert.equal(normalizeInviteCode('XABCD-EFGH-JK27'), 'XABC-DEFG-HJK2-7');
});

test('editInviteCode: typing adds the dashes, with or without typing them', () => {
  for (const typed of ['abcdefghjk27', 'abcd-efgh-jk27']) {
    let value = '', cursor = 0;
    for (const key of typed) ({ value, cursor } = editInviteCode(value.slice(0, cursor) + key + value.slice(cursor), cursor + 1));
    assert.deepEqual({ value, cursor }, { value: 'ABCD-EFGH-JK27', cursor: 14 }, typed);
  }
});

test('editInviteCode: the cursor stays where the edit was', () => {
  // Backspace on E, then on the dash: it steps over the dash instead of sticking.
  assert.deepEqual(editInviteCode('ABCD-FGH', 5, true), { value: 'ABCD-FGH', cursor: 4 });
  assert.deepEqual(editInviteCode('ABCDEFGH', 4, true), { value: 'ABCD-EFGH', cursor: 4 });
  // Delete on the dash moves past it.
  assert.deepEqual(editInviteCode('ABCDEFGH', 4), { value: 'ABCD-EFGH', cursor: 5 });
  // A letter typed in the middle.
  assert.deepEqual(editInviteCode('ABXCD-EF', 3), { value: 'ABXC-DEF', cursor: 3 });
  // A message pasted into an empty field.
  assert.deepEqual(editInviteCode('Code: ABCD-EFGH-JK27', 20), { value: 'ABCD-EFGH-JK27', cursor: 14 });
  assert.deepEqual(editInviteCode('', 0, true), { value: '', cursor: 0 });
});
