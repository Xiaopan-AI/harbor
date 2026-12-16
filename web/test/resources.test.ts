// Checks the comparison pages' house rules (see CONTRIBUTING.md). The articles are TSX, which
// Node's test runner cannot import, so this reads their source text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../src/content/resources/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.tsx'));
const read = (f: string) => readFileSync(new URL(f, dir), 'utf8');
const field = (src: string, name: string) => src.match(new RegExp(`\\n  ${name}: '((?:[^'\\\\]|\\\\.)*)'`))?.[1];

test('every article is registered, with a unique slug', () => {
  const index = read('index.ts');
  const slugs = files.map((f) => field(read(f), 'slug'));
  for (const f of files) assert.ok(index.includes(`'./${f.replace(/\.tsx$/, '')}'`), `${f} is not in index.ts`);
  assert.equal(new Set(slugs).size, files.length);
  for (const s of slugs) assert.match(s ?? '', /^harbr-one-vs-[a-z0-9-]+$/);
});

test('articles follow the content rules', () => {
  for (const f of files) {
    const src = read(f);
    const description = field(src, 'description') ?? '';
    assert.ok(description.length > 0 && description.length <= 160, `${f}: description is ${description.length} characters`);
    for (const key of ['published', 'updated', 'checked']) assert.match(field(src, key) ?? '', /^\d{4}-\d{2}-\d{2}$/, `${f}: ${key}`);
    const urls = [...src.matchAll(/url: '([^']+)'/g)].map((m) => m[1]);
    assert.ok(urls.length >= 3, `${f}: needs sources`);
    for (const u of urls) assert.match(u, /^https:\/\//, `${f}: ${u}`);
    assert.ok(/chooseThem: \[\s*'/.test(src), `${f}: say when the competitor is the better pick`);
    assert.ok(/costs: \[\{ gb: 100,/.test(src) && /costNote: '/.test(src), `${f}: needs the monthly cost table and its note`);
    assert.doesNotMatch(src.replace(/^import .*$/gm, ''), /\bHarbor\b/, `${f}: say "harbr.one", not "Harbor"`);
  }
});
