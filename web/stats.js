/* Sums over the current season's episodes. */

import { noise } from './text.js';
import { hours, sum } from './util.js';
import { VIDEOS, byHermit, name, present, words } from './store.js';

export async function aggregateWords(slugs) {
  const docs = await Promise.all(slugs.map(words));
  const w = {}, b = {}, t = {};
  let n = 0;
  for (const d of docs) {
    n += d.n;
    for (const [k, c] of d.w) w[k] = (w[k] || 0) + c;
    for (const [k, c] of d.b) b[k] = (b[k] || 0) + c;
    for (const [k, c] of d.t) t[k] = (t[k] || 0) + c;
  }
  const top = (m, k) => Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, k);
  return { n, w: top(w, 150), b: top(b, 80).filter(([k]) => !noise(k)), t: top(t, 80).filter(([k]) => !noise(k)), docs };
}

export function lexTotals(list, group) {
  const m = {};
  for (const v of list) for (const [k, c] of Object.entries(v.lex[group] || {})) m[k] = (m[k] || 0) + c;
  return m;
}

/** Every time one Hermit names another, as [speaker, named, times, episode]. Episodes split by voice ("g") also
 *  say what other Hermits heard in them said; in the rest every word counts as the owner's. */
export function* namings(list) {
  for (const v of list) {
    for (const [k, c] of Object.entries(v.m)) yield [v.h, k, c, v];
    for (const [by, x] of Object.entries(v.g || {})) for (const [k, c] of Object.entries(x.m)) yield [by, k, c, v];
  }
}

/** Who a Hermit talks with, in anyone's episodes split by voice: partner -> {sw: back-and-forths, mine: their
 *  words, theirs: the partner's words, while the two were talking to each other}. */
export function talksWith(slug, list) {
  const out = {};
  for (const v of list) {
    for (const [k, n] of Object.entries(v.sw || {})) {
      const [a, b] = k.split('+');
      if (a !== slug && b !== slug) continue;
      const x = out[a === slug ? b : a] ??= { sw: 0, mine: 0, theirs: 0 };
      x.sw += n;
      const [wa, wb] = v.cv?.[k] || [0, 0];
      x.mine += a === slug ? wa : wb; x.theirs += a === slug ? wb : wa;
    }
  }
  return out;
}

/** Who these Hermits name, in anyone's episodes this season. */
export function mentionsBy(slugs) {
  const m = {}, who = new Set(slugs);
  for (const [by, k, c] of namings(VIDEOS)) if (who.has(by)) m[k] = (m[k] || 0) + c;
  return m;
}

/** The seconds an episode's pace is over: its length, less the time other Hermits are talking when it's split
 *  by voice (the build's "os"). */
const ownSecs = v => v.os ?? v.dur;

export const pace = list => { const secs = sum(list, ownSecs); return secs ? sum(list, v => v.w) / (secs / 60) : null; };

/** Words each Hermit says in other Hermits' episodes (known once those are split by voice). */
export function guestWords() {
  const m = {};
  for (const v of VIDEOS) for (const [g, x] of Object.entries(v.g || {})) m[g] = (m[g] || 0) + x.w;
  return m;
}

export function hermitMetrics() {
  const g = byHermit(VIDEOS), out = {};
  const received = {}, asGuest = guestWords();
  for (const [, k, c] of namings(VIDEOS)) received[k] = (received[k] || 0) + c;
  for (const [slug, list] of Object.entries(g)) {
    const secs = sum(list, v => v.dur), w = sum(list, v => v.w);
    const fill = sum(list, v => sum(Object.values(v.lex.Fillers || {}), x => x));
    const rs = list.filter(v => v.r != null);
    out[slug] = {
      slug, name: name(slug), videos: list.length, hours: hours(secs),
      words: w + (asGuest[slug] || 0),      // everything they say, wherever they say it
      ownWords: w,                          // in their own episodes: what the rates below are over
      wpm: pace(list),
      richness: rs.length ? 100 * sum(rs, v => v.r) / rs.length : null,
      laughs: secs ? sum(list, v => v.laugh) / hours(secs) : null,
      fillers: w ? 1000 * fill / w : null,
      given: secs ? sum(list, v => sum(Object.values(v.m), x => x)) / hours(secs) : null,
      received: received[slug] || 0,
      length: list.length ? secs / list.length / 60 : null,
      views: sum(list, v => v.v),
    };
  }
  return out;
}

/** One number for everyone this season, for a chart that ranks them (the selected ones stand out: hbar's `rank`). */
export const pick = (metrics, k) => present().filter(s => metrics[s]).map(s => ({ name: name(s), slug: s, value: metrics[s][k] }));
