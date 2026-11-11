/* What the page knows: the selection (kept in the URL), the data it has fetched, and who and what the current
   season holds. */

import { css } from './util.js';
import { TABS } from './tabs.js';

export const MAX_COMPARE = 3;
const DEFAULTS = { lex: 'Mobs', heat: 'rate' };
export const state = { tab: 'overview', coll: null, sel: [], ...DEFAULTS, search: '', guest: false, ep: null, card: null };
export let META;             // data/meta.json: seasons, the roster, teams, vocabularies
export let VIDEOS;           // the current season's episodes
export const H = {};         // slug -> Hermit
export const VISIT = { prev: null };       // when this browser last looked (unix seconds), for "new since your last visit"
const cache = { words: {}, trans: {}, eps: {}, vids: {} };

async function json(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}

// Each season has its own folder: data/<season>/{videos.json, words/, transcripts/, episodes/}.
export const season = (c = state.coll) => META.seasons.find(s => s.name === c);

const seasonFile = (kind, slug) => `data/${season().slug}/${kind}/${slug}.json`;

/** Fetch a file once and remember it. A failed fetch is forgotten, so the next try asks again. */
function cached(store, key, path) {
  return store[key] ??= json(path).catch(e => { delete store[key]; throw e; });
}

export const words = slug => cached(cache.words, `${state.coll}/${slug}`, seasonFile('words', slug));
export const transcripts = slug => cached(cache.trans, `${state.coll}/${slug}`, seasonFile('transcripts', slug));
export const episodes = slug => cached(cache.eps, `${state.coll}/${slug}`, seasonFile('episodes', slug));
export const seasonVideos = s => cached(cache.vids, s.name, `data/${s.slug}/videos.json`);

export async function loadMeta() {
  META = await json('data/meta.json');
  for (const h of META.hermits) H[h.slug] = h;
}

/** Make VIDEOS the current season's episodes, and drop an episode link that isn't in it. */
export async function loadSeason() {
  VIDEOS = await seasonVideos(season());
  if (state.ep && !VIDEOS.some(v => v.id === state.ep)) state.ep = null;
}

export const statusData = () => cached(cache, 'status', 'data/status.json');
export const added = v => v.a ?? v.ts ?? 0;      // when the stats got the episode (older builds: its release time)

/** The previous season of the same series, if there is one. */
export const lastSeason = () => { const ss = META.seasons, i = ss.findIndex(s => s.name === state.coll); return ss.slice(i + 1).find(s => s.series === ss[i].series) || null; };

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
export const color = slug => { const i = comparing() ? state.sel.indexOf(slug) : -1; return i >= 0 ? css(`--s${i + 1}`) : css('--s1'); };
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

export function readHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  state.tab = TABS[q.get('tab')] ? q.get('tab') : 'overview';       // an unknown tab is the front page, not a blank one
  state.coll = META.collections.includes(q.get('season')) ? q.get('season') : META.collections[0];
  if (META.lexicon[q.get('lex')]) state.lex = q.get('lex');
  if (q.has('heat')) state.heat = q.get('heat') === 'raw' ? 'raw' : 'rate';
  if (q.has('guest')) state.guest = q.get('guest') === '1';
  state.sel = (q.get('h') || '').split(',').filter(s => H[s]);
  state.search = q.get('q') || '';
  state.ep = q.get('ep') || null;          // checked against the season once it's loaded
  state.card = q.get('card') || null;      // a shared card or tile to scroll to, once drawn
}

/** The URL hash for a state (the current one, or one with some fields changed). */
export function hashFor(changes = {}) {
  const s = { ...state, ...changes }, q = new URLSearchParams();
  q.set('tab', s.tab);
  if (s.coll !== META.collections[0]) q.set('season', s.coll);
  if (s.sel.length) q.set('h', s.sel.join(','));
  if (s.tab === 'search' && s.search) q.set('q', s.search);
  if (s.tab === 'search' && s.guest) q.set('guest', '1');
  if (s.tab === 'words' && s.lex !== DEFAULTS.lex) q.set('lex', s.lex);
  if (s.tab === 'interactions' && s.heat !== DEFAULTS.heat) q.set('heat', s.heat);
  if (s.ep) q.set('ep', s.ep);
  if (s.card) q.set('card', s.card);
  return '#' + q.toString();
}

export function writeHash() { history.replaceState(null, '', hashFor()); }
export const epHref = id => hashFor({ ep: id });
export const searchHref = (phrase, sel = state.sel) => hashFor({ tab: 'search', search: phrase, sel, ep: null });

/** Episode pages are real history entries, so the browser's Back button closes them. */
export function openEpisode(id) { location.hash = epHref(id); }

export const TAB_NAMES = { overview: 'Overview', search: 'Search', words: 'Words', interactions: 'Interactions', speech: 'Speech', videos: 'Videos', status: 'Status' };

/** Remember when this browser last looked. Reloads within a few hours count as the same visit, so what's
    new doesn't vanish on refresh. */
export function readVisit() {
  try {
    const now = Math.floor(Date.now() / 1000), v = JSON.parse(localStorage.getItem('visit') || '{}');
    VISIT.prev = v.seen && now - v.seen < 6 * 3600 ? v.prev ?? null : v.seen ?? null;
    localStorage.setItem('visit', JSON.stringify({ seen: now, prev: VISIT.prev }));
  } catch { /* storage blocked: everything counts as this week */ }
}
