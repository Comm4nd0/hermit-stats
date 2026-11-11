// The page counts search hits itself, so its tokenizer has to agree with the build's (hermitstats/text.py).
// tests/fixtures/text.json holds the cases both sides are held to.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { countPhrase, esc, excerpt, highlight, noise, slugify, tokenize } from '../../web/text.js';

const cases = JSON.parse(readFileSync(new URL('../fixtures/text.json', import.meta.url)));

test('tokenize matches the build', () => {
  for (const [text, want] of cases.tokenize) assert.deepEqual(tokenize(text), want, text);
});

test('phrase counts match the build', () => {
  for (const [text, phrase, want] of cases.phrases) assert.equal(countPhrase(tokenize(text), tokenize(phrase)), want, `${phrase} in ${text}`);
});

test('noise phrases match the build', () => {
  for (const [phrase, want] of cases.noise) assert.equal(noise(phrase), want, phrase);
});

test('an excerpt is cut around the phrase, not a word that contains it', () => {
  const pad = n => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
  const text = `I know ${pad(80)} oh no it broke ${pad(80)}`;
  const cut = excerpt(text, ['no']);
  assert.ok(cut.includes('oh no it broke'), cut);
  assert.ok(cut.startsWith('… ') && cut.endsWith(' …'));
  assert.equal(excerpt('short and sweet', ['sweet']), 'short and sweet');
});

test('highlight marks whole words only, and escapes the rest', () => {
  assert.equal(highlight('I know, no <way>', ['no']), 'I know, <mark>no</mark> &lt;way&gt;');
  assert.equal(highlight('Oh, NO! oh no', ['oh', 'no']), '<mark>Oh, NO</mark>! <mark>oh no</mark>');
  assert.equal(highlight('c++ and c', ['c']), '<mark>c</mark>++ and <mark>c</mark>');
});

test('esc and slugify', () => {
  assert.equal(esc(`<a href="x">Tom & 'Jerry'</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(slugify('Who’s talking, and when?'), 'whos-talking-and-when');
});
