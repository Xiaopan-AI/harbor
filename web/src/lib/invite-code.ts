// Invite codes look like ABCD-EFGH-JKLM and are stored with their dashes. People type and paste them every
// other way, so the form and the server both read them through here. Runs in the browser: no Node imports.
const LENGTH = 12;
const letters = (text: string) => text.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
const group = (code: string) => code.match(/.{1,4}/g)?.join('-') ?? '';

/** The letters of the code in `text`: a whole code found inside other words (a pasted message), else all of it. */
function read(text: string): string {
  const found = text.normalize('NFKC').toUpperCase()
    .match(/(?:^|[^A-Z0-9])([A-Z2-7]{4}\p{Pd}?[A-Z2-7]{4}\p{Pd}?[A-Z2-7]{4})(?![A-Z0-9])/u);
  return letters(found ? found[1] : text);
}

/** The code as stored, from any mix of case, dashes and spaces. A wrong length stays wrong, so it matches nothing. */
export const normalizeInviteCode = (text: string) => group(read(text));

/** What the field shows after an edit, and where its cursor goes. `backspace`: stay before a dash, not after it. */
export function editInviteCode(text: string, cursor: number, backspace = false): { value: string; cursor: number } {
  const value = group(read(text).slice(0, LENGTH));
  const before = letters(text.slice(0, cursor)).length;
  const dashes = Math.floor((backspace ? Math.max(0, before - 1) : before) / 4);
  return { value, cursor: Math.min(value.length, before + dashes) };
}
