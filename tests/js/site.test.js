// The search's word forms and index hash, the page's addresses, and where the network chart puts people.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { labelSides, networkLayout } from '../../web/network.js';
import { excerpt, highlight, keyHash, wordForms } from '../../web/text.js';

const cases = JSON.parse(readFileSync(new URL('../fixtures/text.json', import.meta.url)));

test('index hash matches the build', () => {
  for (const [key, want] of cases.hash) assert.equal(keyHash(key), want, key);
});

test('a word finds its plural and possessive, whichever was typed', () => {
  for (const [one, many] of [['diamond', 'diamonds'], ['box', 'boxes'], ['berry', 'berries'], ['glass', 'glasses'], ['axe', 'axes'], ['zombie', 'zombies']]) {
    assert.ok(wordForms(one).includes(many), `${one} -> ${wordForms(one)}`);
    assert.ok(wordForms(many).includes(one), `${many} -> ${wordForms(many)}`);
    assert.ok(wordForms(many).includes(`${one}'s`), many);
  }
  assert.ok(wordForms("grian's").includes('grian'));
});

test('small words, numbers and contractions are only themselves', () => {
  for (const w of ['that', "that's", 'is', 'no', '100', "don't", 'this', 'its']) assert.deepEqual(wordForms(w), [w]);
});

test('excerpt and highlight take several forms', () => {
  const forms = [[['diamond'], ['diamonds']]];
  assert.equal(highlight('a diamond, two diamonds', forms.flat()), 'a <mark>diamond</mark>, two <mark>diamonds</mark>');
  assert.equal(excerpt('some diamonds', forms.flat()), 'some diamonds');
});

/* The address bar: a stand-in for the browser's. */
const META = { hermits: [{ slug: 'grian', name: 'Grian', short: 'Grian' }, { slug: 'mumbo-jumbo', name: 'Mumbo', short: 'Mumbo' }],
  seasons: [{ name: 'Season 11', slug: 'season-11', series: 'Hermitcraft' }, { name: 'Season 10', slug: 'season-10', series: 'Hermitcraft' }],
  collections: ['Season 11', 'Season 10'], lexicon: { Mobs: ['creeper'], Fillers: ['um'] } };
const steps = [];
const at = url => Object.assign(globalThis.location, { pathname: url.split('#')[0], hash: url.includes('#') ? '#' + url.split('#')[1] : '' });
globalThis.location = { origin: 'https://example.test' };
globalThis.history = { pushState: (_a, _b, u) => { steps.push(['push', u]); at(u); }, replaceState: (_a, _b, u) => { steps.push(['replace', u]); at(u); } };
globalThis.fetch = async () => ({ ok: true, json: async () => META });
const store = await import('../../web/store.js');
await store.loadMeta();
const { state, readUrl, urlFor, writeUrl, inPage } = store;
const open = url => { at(url); readUrl(); writeUrl(); };
beforeEach(() => { open('/'); steps.length = 0; });

test('a season and one Hermit are the path, the rest is after the #', () => {
  assert.equal(urlFor(), '/');
  assert.equal(urlFor({ sel: ['grian'] }), '/season-11/grian/');
  assert.equal(urlFor({ coll: 'Season 10', tab: 'speech' }), '/season-10/#tab=speech');
  assert.equal(urlFor({ sel: ['grian', 'mumbo-jumbo'], tab: 'search', search: 'oh no', all: true }), '/#tab=search&h=grian%2Cmumbo-jumbo&q=oh+no&all=1');
  for (const url of ['/season-10/grian/#tab=words&lex=Fillers', '/season-10/#tab=search&h=grian%2Cmumbo-jumbo&q=hi&guest=1', '/#ep=abc']) {
    open(url);
    assert.equal(urlFor(), url);
  }
});

test('links from before the pages existed still work', () => {
  open('/#tab=interactions&season=Season+10&h=grian');
  assert.deepEqual([state.tab, state.coll, state.sel], ['mentions', 'Season 10', ['grian']]);
  assert.equal(globalThis.location.pathname + globalThis.location.hash, '/season-10/grian/#tab=mentions');
  open('/#tab=interactions&card=best-double-acts');
  assert.equal(state.tab, 'conversations');
  open('/#tab=toString&season=Season+99&h=constructor,grian');
  assert.deepEqual([state.tab, state.coll, state.sel], ['overview', 'Season 11', ['grian']]);
});

test('Back undoes going somewhere, not a chart setting', () => {
  state.tab = 'words'; writeUrl();
  state.lex = 'Fillers'; writeUrl();
  state.sel = ['grian']; writeUrl();
  writeUrl();
  assert.deepEqual(steps, [['push', '/#tab=words'], ['replace', '/#tab=words&lex=Fillers'], ['push', '/season-11/grian/#tab=words&lex=Fillers']]);
});

test('only links to the page itself stay in it', () => {
  const link = (href, base = 'https://example.test') => inPage(new URL(href, base));
  for (const u of ['/', '/#tab=status', '/season-10/', '/season-11/grian/#tab=words']) assert.ok(link(u), u);
  for (const u of ['/og.png', '/season-11/nobody/', '/season-11/grian/x', '/data/meta.json', 'https://youtu.be/x']) assert.ok(!link(u), u);
});

test('the network fills its box and stays in it', () => {
  const nodes = Array.from({ length: 26 }, (_, i) => ({ id: `h${i}`, name: 'Hermit' + i, size: 12 + i }));
  const links = nodes.flatMap((n, i) => [1, 5].map(d => [n.id, nodes[(i + d) % 26].id, 1 / d]));
  for (const [w, h] of [[300, 410], [1260, 490]]) {
    const places = networkLayout(nodes, links, w, h), xs = Object.values(places);
    for (const [x, y] of xs) assert.ok(x >= -0.01 && x <= w + 0.01 && y >= -0.01 && y <= h + 0.01, `${x},${y}`);
    assert.deepEqual(networkLayout(nodes, links, w, h), places);
    const sides = labelSides(nodes, places, w, 11);
    assert.ok(nodes.every(n => ['left', 'right', 'top', 'bottom'].includes(sides[n.id])));
  }
});

test('the landscape has one square block for every episode, in its week, and none on top of another', async () => {
  const { lay } = await import('../../web/blocks.js');
  const day = (w, i) => new Date(Date.UTC(2026, 0, 5 + 7 * w + (i % 7))).toISOString().slice(0, 10);
  for (const [weeks, piles] of [[60, w => 6 + (w * 7) % 19], [8, () => 18], [3, w => w === 1 ? 0 : 1], [1, () => 1]]) {
    const list = Array.from({ length: weeks }, (_, w) => Array.from({ length: piles(w) }, (_, i) => ({ id: `${w}-${i}`, d: day(w, i), w }))).flat();
    for (const [W, want, most] of [[1440, 135, 200], [390, 100, 160]]) {
      const land = lay(list, W, want, most);
      assert.equal(new Set(land.blocks.map(b => b.v.id)).size, list.length);
      assert.equal(new Set(land.blocks.map(b => `${b.col},${b.row}`)).size, list.length);
      assert.ok(land.height <= most && land.height > 0, `${land.height} tall`);
      assert.ok(land.blocks.every(b => Math.floor(b.col / land.c) === b.v.w && b.depth >= 0 && (b.row + 1) * land.size <= land.height + 0.01));
    }
  }
  assert.deepEqual(lay([], 1440, 135, 200).blocks, []);
});
