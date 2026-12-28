/* What the page knows: the selection (kept in the URL), the data it has fetched, and who and what the current
   season holds. */

import { css, loadImage } from './util.js';

export const MAX_COMPARE = 3;
const DEFAULTS = { lex: 'Mobs', heat: 'rate' };
export const state = { tab: 'overview', coll: null, sel: [], ...DEFAULTS, search: '', guest: false, all: false, ep: null, card: null };
export let META;             // data/meta.json: seasons, the roster, teams, vocabularies
export let VIDEOS;           // the current season's episodes
export const H = {};         // slug -> Hermit
export const VISIT = { prev: null };       // when this browser last looked (unix seconds), for "new since your last visit"
const cache = { words: {}, eps: {}, vids: {}, index: {}, facts: {} };

async function json(path) {
  const r = await fetch('/data/' + path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  if (!path.endsWith('.gz')) return r.json();
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes[0] !== 0x1f) return JSON.parse(new TextDecoder().decode(bytes));      // a server that says it's gzip has had it unpacked already
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
}

// Each season has its own folder: data/<season>/{videos.json, facts.json, words/, episodes/, index/}.
export const season = (c = state.coll) => META.seasons.find(s => s.name === c);

/** Fetch a file once and remember it. A failed fetch is forgotten, so the next try asks again. */
function cached(store, key, path) {
  return store[key] ??= json(path).catch(e => { delete store[key]; throw e; });
}

export const words = slug => cached(cache.words, `${state.coll}/${slug}`, `${season().slug}/words/${slug}.json`);
export const seasonVideos = s => cached(cache.vids, s.name, `${s.slug}/videos.json`);
export const seasonFacts = () => cached(cache.facts, state.coll, `${season().slug}/facts.json`);

/** One episode: {tr: transcript chunks [start, text, speaker if not the owner], mt: mentions, x: standout words}. */
export const episode = (id, s = season()) => cached(cache.eps, id, `${s.slug}/episodes/${id}.json`);

/** One shard of a season's search index (hermitstats/index.py). It's only there compressed, to keep the site small. */
export const indexShard = (s, i) => cached(cache.index, `${s.slug}/${i}`, `${s.slug}/index/${i}.json.gz`);

/** Every Hermit's numbers for every season: season name -> slug -> numbers (hermitstats/summary.py). */
export const historyData = () => cached(cache, 'history', 'history.json');
export const statusData = () => cached(cache, 'status', 'status.json');

export async function loadMeta() {
  META = await json('meta.json');
  for (const h of META.hermits) H[h.slug] = { ...h, avatar: h.avatar ? '/' + h.avatar : null };
}

/** Make VIDEOS the current season's episodes, and drop a selection or an episode link that isn't in it. */
export async function loadSeason() {
  VIDEOS = await seasonVideos(season());
  if (state.ep && !VIDEOS.some(v => v.id === state.ep)) state.ep = null;
  state.sel = state.sel.filter(s => present().includes(s));
}

export const added = v => v.a ?? v.ts ?? 0;      // when the stats got the episode (older builds: its release time)

/** The seasons of the current one's series, oldest first. */
export const seriesSeasons = () => META.seasons.filter(s => s.series === season().series).reverse();

/** The previous season of the same series, if there is one. */
export const lastSeason = () => { const ss = seriesSeasons(); return ss[ss.findIndex(s => s.name === state.coll) - 1] ?? null; };

/** Whether a season's words are credited to whoever said them (else everything said is the channel owner's). */
export const voiceSplit = (c = state.coll) => (META.voices ?? []).includes(c);

/** Everyone with an episode this season, by name. Worked out once per season. */
let presentOf = null;

let presentList = [];

export function present() {
  if (presentOf !== VIDEOS) {
    presentOf = VIDEOS;
    presentList = [...new Set(VIDEOS.map(v => v.h))].sort((a, b) => H[a].short.localeCompare(H[b].short));
  }
  return presentList;
}

export const scope = () => state.sel.length ? state.sel : present();           // hermits the charts cover
export const vids = () => { const s = new Set(scope()); return VIDEOS.filter(v => s.has(v.h)); };
export const comparing = () => state.sel.length >= 1 && state.sel.length <= MAX_COMPARE;
/** A selected Hermit's ore (diamond, copper, amethyst); everyone else is the green of an XP bar. */
export const color = slug => { const i = comparing() ? state.sel.indexOf(slug) : -1; return i >= 0 ? css(`--s${i + 1}`) : css('--xp'); };

/** In a chart of everyone, the selected Hermits keep their colour and the rest step back. */
export const rankColor = slug => state.sel.length && !state.sel.includes(slug) ? css('--dim') : color(slug);

export const hermitcraft = () => season().series === 'Hermitcraft';
export const people = () => hermitcraft() ? 'Hermits' : 'players';      // the Life Series isn't only Hermits

/** Wording for the season: outside Hermitcraft not everyone is a Hermit (the rest are friends of the Hermits). */
export const words4 = s => hermitcraft() || !s ? s : s.replace(/\bHermits\b/g, 'players').replace(/\bHermit\b/g, 'player');

export const friend = slug => !hermitcraft() && H[slug] && !H[slug].hermit;
export const seasonTeams = () => Object.entries(META.teams?.[state.coll] ?? {});
export const byHermit = list => { const m = {}; for (const v of list) (m[v.h] ??= []).push(v); return m; };
export const name = slug => H[slug]?.short ?? slug;

// Channel name, plus what everyone calls them when the channel name doesn't say it (Solidarity (Jimmy)).
export const fullName = slug => { const h = H[slug]; return h.name.toLowerCase().includes(h.short.toLowerCase()) ? h.name : `${h.name} (${h.short})`; };

export const teamPressed = members => {
  const m = members.filter(s => present().includes(s));
  return m.length > 0 && m.length === state.sel.length && m.every(s => state.sel.includes(s));
};

/** Pictures for the charts, once they've loaded: slug -> canvas. Square, as heads are. */
export const FACES = {};

export function loadFaces(slugs) {
  return Promise.all(slugs.filter(s => H[s]?.avatar && !(s in FACES)).map(async s => {
    const img = await loadImage(H[s].avatar);
    if (!img) return;
    const c = document.createElement('canvas'), x = c.getContext('2d');
    c.width = c.height = 48;
    x.drawImage(img, 0, 0, 48, 48);
    FACES[s] = c;
  }));
}

/* The URL. The season and a single Hermit are a real page (/season-11/grian/, written by hermitstats/pages.py with
   its own title and link preview); everything else is after the #. */

export const TAB_NAMES = { overview: 'Overview', search: 'Search', words: 'Words', mentions: 'Mentions', conversations: 'Conversations',
  speech: 'Speech', videos: 'Videos', seasons: 'Seasons', status: 'Status' };

// Mentions and Conversations were one tab: links to it still work, and go to the half with their card.
const CONVERSATION_CARDS = /heard|social|conversation|double-acts|guests|talks-with/;

function tabOf(q) {
  const t = q.get('tab');
  if (t === 'interactions') return CONVERSATION_CARDS.test(q.get('card') || '') ? 'conversations' : 'mentions';
  return Object.hasOwn(TAB_NAMES, t) ? t : 'overview';       // an unknown tab is the front page, not a blank one
}

const segments = path => path.split('/').filter(s => s && s !== 'index.html');

/** Whether a link stays in the page: the front page, a season, or a Hermit in one. */
export function inPage(a) {
  if (a.origin !== location.origin) return false;
  const [s, h, ...rest] = segments(a.pathname);
  return !rest.length && (!s || META.seasons.some(x => x.slug === s)) && (!h || Object.hasOwn(H, h));
}

let fromUrl = false, lastKey = null;

export function readUrl() {
  const q = new URLSearchParams(location.hash.slice(1)), [s, h] = segments(location.pathname);
  const at = META.seasons.find(x => x.slug === s)?.name;
  state.tab = tabOf(q);
  state.coll = META.collections.includes(q.get('season')) ? q.get('season') : at ?? META.collections[0];
  state.lex = Object.hasOwn(META.lexicon, q.get('lex') ?? '') ? q.get('lex') : DEFAULTS.lex;
  state.heat = q.get('heat') === 'raw' ? 'raw' : DEFAULTS.heat;
  state.guest = q.get('guest') === '1';
  state.all = q.get('all') === '1';
  state.sel = (q.has('h') ? q.get('h').split(',') : [h]).filter(x => Object.hasOwn(H, x ?? ''));
  state.search = q.get('q') || '';
  state.ep = q.get('ep') || null;          // checked against the season once it's loaded
  state.card = q.get('card') || null;      // a shared card or tile to scroll to, once drawn
  fromUrl = true;
}

/** The URL of a state (the current one, or one with some fields changed). */
export function urlFor(changes = {}) {
  const s = { ...state, ...changes }, q = new URLSearchParams();
  const one = s.sel.length === 1 ? s.sel[0] : null;
  if (s.tab !== 'overview') q.set('tab', s.tab);
  if (s.sel.length > 1) q.set('h', s.sel.join(','));
  if (s.tab === 'search' && s.search) q.set('q', s.search);
  if (s.tab === 'search' && s.guest) q.set('guest', '1');
  if (s.tab === 'search' && s.all) q.set('all', '1');
  if (s.tab === 'words' && s.lex !== DEFAULTS.lex) q.set('lex', s.lex);
  if (s.tab === 'mentions' && s.heat !== DEFAULTS.heat) q.set('heat', s.heat);
  if (s.ep) q.set('ep', s.ep);
  if (s.card) q.set('card', s.card);
  const path = one ? `/${season(s.coll).slug}/${one}/` : s.coll !== META.collections[0] ? `/${season(s.coll).slug}/` : '/';
  return path + (q.size ? '#' + q : '');
}

/** Put the state in the address bar. Going somewhere (a tab, a season, a Hermit, a search, an episode) is a step
    the Back button undoes; a chart's own setting isn't. */
export function writeUrl() {
  const url = urlFor(), key = JSON.stringify([state.tab, state.coll, state.sel, state.search, state.guest, state.all, state.ep]);
  if (url !== location.pathname + location.hash) history[fromUrl || key === lastKey ? 'replaceState' : 'pushState'](null, '', url);
  lastKey = key;
  fromUrl = false;
}

export const epHref = (id, coll = state.coll) => urlFor({ ep: id, coll, ...(coll !== state.coll ? { sel: [], tab: 'overview' } : {}) });
export const searchHref = (phrase, sel = state.sel) => urlFor({ tab: 'search', search: phrase, sel, ep: null, all: false, guest: false });

/** What the page is showing, for the browser's tab, history and bookmarks. */
export function pageTitle() {
  const what = hermitcraft() ? `Hermitcraft ${state.coll}` : `${season().series}: ${state.coll}`;
  const site = 'Hermit Stats';
  if (state.ep) return `${VIDEOS.find(v => v.id === state.ep).t} | ${site}`;
  if (state.tab === 'status') return `Status | ${site}`;
  const team = seasonTeams().find(([, m]) => teamPressed(m));
  const who = !state.sel.length ? '' : team ? team[0]
    : state.sel.length > MAX_COMPARE ? `${state.sel.length} ${people()}` : new Intl.ListFormat('en-GB').format(state.sel.map(name));
  const tab = state.tab === 'overview' ? '' : state.tab === 'search' && state.search ? `“${state.search}”` : TAB_NAMES[state.tab];
  if (!who && !tab && state.coll === META.collections[0]) return site;
  return [[tab, who].filter(Boolean).join(' · '), what].filter(Boolean).join(' in ') + ` | ${site}`;
}

/** Remember when this browser last looked. Reloads within a few hours count as the same visit, so what's
    new doesn't vanish on refresh. */
export function readVisit() {
  try {
    const now = Math.floor(Date.now() / 1000), v = JSON.parse(localStorage.getItem('visit') || '{}');
    VISIT.prev = v.seen && now - v.seen < 6 * 3600 ? v.prev ?? null : v.seen ?? null;
    localStorage.setItem('visit', JSON.stringify({ seen: now, prev: VISIT.prev }));
  } catch { /* storage blocked: everything counts as this week */ }
}

/* YouTube counts a view from the first frame since META.views_changed, not after 30 seconds, and older views
   weren't recounted: views, and likes per view, don't compare across that day. */

export const viewsChanged = () => {
  const day = META.views_changed;
  return day && VIDEOS.some(v => v.d && v.d >= day) && VIDEOS.some(v => v.d && v.d < day) ? day : null;
};
export const sameViews = (a, b) => !META.views_changed || ((a.d || '') >= META.views_changed) === ((b.d || '') >= META.views_changed);
export const likeRate = v => v.v && v.l != null ? 1000 * v.l / (v.lv ?? v.v) : null;      // lv: the views when the likes were counted

/** Follow one of urlFor's links from a script (a chart's click). app.js does the going. */
export const go = href => document.dispatchEvent(new CustomEvent('goto', { detail: href }));
export const openEpisode = (id, coll) => go(epHref(id, coll));
