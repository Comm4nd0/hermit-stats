/* The Search tab. Counts come from the season's index (hermitstats/index.py): a few small files, whatever the word.
   Only the episodes whose moments are listed are fetched whole. */

import { countPhrase, esc, excerpt, highlight, keyHash, noise, tokenize, wordForms } from './text.js';
import { $, clock, css, full, hours, narrow, sum, ytUrl } from './util.js';
import {
  H, MAX_COMPARE, META, VIDEOS, byHermit, epHref, episode, go, indexShard, name, scope,
  searchHref, season, seasonVideos, seriesSeasons, state, words,
} from './store.js';
import { PIXEL, axis, base, block, card, countByWeek, faceAxis, hbar, legend, tip, weekly } from './charts.js';
import { renderToken, reset, toggle, update } from './app.js';

const MOMENTS = 50;      // moments shown at a time
const AT_ONCE = 8;       // episodes fetched together

/** What was asked for: [{label, exact, forms(season): [[word, ...], ...]}], at most three. "In quotes" is just that;
    otherwise the last word's plural and possessive count too. */
function parse(text) {
  return text.split(',').map(raw => {
    const exact = /^\s*["“”].*["“”]\s*$/.test(raw), toks = tokenize(raw);
    return toks.length ? { label: toks.join(' '), exact, forms: s => {
      // Transcripts have some names corrected, so a search for the captions' spelling must be too.
      const fixes = s.respell ?? {}, ws = toks.map(t => t.replace(/^[^']+/, w => fixes[w] ?? w)), last = ws.at(-1);
      return (exact ? [last] : wordForms(last)).map(w => [...ws.slice(0, -1), w]);
    } } : null;
  }).filter(Boolean);
}

/** One word's or pair's entries in a season's index: calls back with (episode number, speaker or null for the
    owner, times). */
async function entries(s, key, f) {
  const lists = (await indexShard(s, keyHash(key) % s.index))[key];
  if (!lists) return;
  const [own, guests = []] = lists;
  for (let i = 0, e = 0; i < own.length; i += 2) { e += own[i]; f(e, null, own[i + 1]); }
  for (let i = 0, e = 0; i < guests.length; i += 3) { e += guests[i]; f(e, META.hermits[guests[i + 1]].slug, guests[i + 2]); }
}

/** Every time a phrase is said in a season: Map of "episode number|speaker" -> times ('' for the owner). Up to two
    words come straight from the index; for a longer phrase it says which episodes have every pair in it, and those
    are read, telling `reading` how many. `guest`: leave out the owners. `heard` gets each form that turned up and how often. */
async function counts(s, list, phrase, guest, heard, reading) {
  const out = new Map();
  await Promise.all(phrase.forms(s).map(async form => {
    const label = form.join(' ');
    const note = n => { heard[label] = (heard[label] || 0) + n; };
    const add = (e, who, n) => { if (guest && !who) return; const k = `${e}|${who ?? ''}`; out.set(k, (out.get(k) || 0) + n); note(n); };
    if (form.length <= 2) return entries(s, label, add);
    let both = null;
    for (const pair of await Promise.all(form.slice(1).map(async (w, i) => {
      const has = new Set();
      await entries(s, `${form[i]} ${w}`, (e, who) => has.add(`${e}|${who ?? ''}`));
      return has;
    }))) both = both ? new Set([...both].filter(k => pair.has(k))) : pair;
    const eps = [...new Set([...both].filter(k => !guest || !k.endsWith('|')).map(k => +k.split('|')[0]))];
    reading(0, eps.length);
    for (let i = 0; i < eps.length; i += AT_ONCE * 2) await Promise.all(eps.slice(i, i + AT_ONCE * 2).map(async e => {
      const v = list[e], said = {};
      for (const [, text, who = v.h] of (await episode(v.id, s)).tr) {
        const n = countPhrase(tokenize(text), form);
        if (n && H[who]) said[who] = (said[who] || 0) + n;
      }
      for (const [who, n] of Object.entries(said)) add(e, who === v.h ? null : who, n);
      reading(1, 0);
    }));
  }));
  return out;
}

export async function searchTab(token) {
  const input = $('#search-input'), where = $('#search-where'), which = $('#search-seasons');
  input.value = state.search;
  where.hidden = !VIDEOS.some(v => v.sp);      // "as a guest" needs episodes split by voice
  where.value = state.guest && !where.hidden ? 'guest' : '';
  where.onchange = () => { state.guest = where.value === 'guest'; update(); };
  which.value = state.all ? 'all' : '';
  which.lastElementChild.textContent = `Every ${season().series} season`;
  which.onchange = () => { state.all = which.value === 'all'; update(); };
  const guest = !where.hidden && state.guest, all = state.all;
  const asked = parse(state.search), phrases = asked.slice(0, MAX_COMPARE);
  $('#search-examples').hidden = !!phrases.length;
  busy(null);
  if (!phrases.length) return catchphraseBoard(token);

  busy('Searching…');
  const seasons = all ? seriesSeasons() : [season()], lists = {};
  const found = [];            // {s, v, who, i, n}: `who` says phrase i n times in episode v of season s
  const heard = phrases.map(() => ({}));
  let read = 0, toRead = 0;
  const reading = (done, more) => {        // a longer phrase takes a while: say how far along it is
    read += done; toRead += more;
    if (token === renderToken && toRead > AT_ONCE * 2) busy(`Reading ${full(read)} of ${full(toRead)} episodes for the whole phrase…`);
  };
  try {
    await Promise.all(seasons.map(async s => {
      const list = lists[s.name] = await seasonVideos(s);
      const per = await Promise.all(phrases.map((p, i) => counts(s, list, p, guest, heard[i], reading)));
      per.forEach((m, i) => { for (const [k, n] of m) {
        const [e, who] = k.split('|'), v = list[e];
        found.push({ s, v, who: who || v.h, i, n });
      } });
    }));
  } catch (e) {
    if (token === renderToken) busy(null);
    throw e;
  }
  const el = reset('search-cards', token);
  if (!el) return;
  busy(null);
  const labels = phrases.map(p => p.label), many = phrases.length > 1;
  const sc = new Set(scope()), mine = found.filter(f => !state.sel.length || sc.has(f.who));
  const pcolor = i => css(`--s${i + 1}`);
  const footage = {};          // Hermit -> hours, over the seasons searched
  for (const list of Object.values(lists)) for (const v of list) footage[v.h] = (footage[v.h] || 0) + hours(v.dur);

  // Which forms were counted: "diamonds 2,214, diamond 693".
  const forms = heard.map((h, i) => Object.entries(h).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
    .map(([w, n]) => `${w} ${full(n)}`).join(', ') || `${labels[i]} 0`);
  const loose = phrases.some((p, i) => !p.exact && Object.keys(heard[i]).length > 1);
  card(el, { title: 'Times said, by Hermit', sub: forms.join(' · ')
      + (loose ? ' · put it in “quotes” for just that form' : '') + (asked.length > phrases.length ? ` · only the first ${MAX_COMPARE} are searched` : ''),
    build: () => {
      const said = {};
      for (const f of found) (said[f.who] ??= phrases.map(() => 0))[f.i] += f.n;
      const rows = Object.entries(said).map(([s, ns]) => {
        const r = { name: name(s), slug: s, hours: footage[s] || 0 };
        phrases.forEach((_, i) => { r['p' + i] = ns[i]; r['r' + i] = r.hours ? ns[i] / r.hours : null; });
        return r;
      }).filter(r => !many || !state.sel.length || sc.has(r.slug)).sort((a, b) => b.p0 - a.p0 || (b.p1 || 0) - (a.p1 || 0));
      if (!rows.length) return { empty: 'Not said in the selected episodes.' };
      const table = { cols: [{ k: 'name', label: 'Hermit' }, ...phrases.flatMap((_, i) => [{ k: 'p' + i, label: `“${labels[i]}”`, n: true },
        { k: 'r' + i, label: 'per hour', n: true, f: v => v == null ? '—' : v.toFixed(2) }])], rows };
      if (!many) return { ...hbar(rows.map(r => ({ name: r.name, slug: r.slug, value: r.p0, extra: r.r0 != null ? `<br>${r.r0.toFixed(1)} per hour of footage` : '' })),
        { unit: 'times', rank: true, show: full }), table };
      return {
        height: Math.max(160, rows.length * 34 + 40),
        option: {
          ...base(), legend: legend(),
          grid: { ...base().grid, left: 16, top: 32 },
          tooltip: { ...base().tooltip, trigger: 'axis', axisPointer: { type: 'shadow' },
            formatter: ps => `<div class="hovercard">${esc(ps[0].name)}` + ps.map(p => `<br><b>${full(p.value)}</b> “${esc(p.seriesName)}”`
              + (rows[p.dataIndex]['r' + p.seriesIndex] != null ? ` · ${rows[p.dataIndex]['r' + p.seriesIndex].toFixed(1)} per hour of footage` : '')).join('') + '</div>' },
          xAxis: axis({ type: 'value', axisLabel: { show: false }, splitLine: { show: false } }),
          yAxis: faceAxis(rows.map(r => r.name), rows.map(r => r.slug)),
          series: phrases.map((_, i) => ({ type: 'bar', name: labels[i], barMaxWidth: 12, barGap: '20%',
            itemStyle: { color: block(pcolor(i)) },
            label: { show: true, position: 'right', color: css('--ink'), fontFamily: PIXEL, fontSize: 18, formatter: p => full(p.value) },
            data: rows.map(r => r['p' + i]) })),
        },
        onClick: p => toggle(rows[p.dataIndex].slug),
        table,
      };
    } });
  if (all) card(el, { title: 'Season by season', sub: 'Times said per hour of footage, so long and short seasons compare fairly',
    build: () => {
      const rate = seasons.map(s => {
        const hrs = sum(lists[s.name].filter(v => !state.sel.length || sc.has(v.h)), v => hours(v.dur));
        return phrases.map((_, i) => { const n = sum(mine.filter(f => f.s === s && f.i === i), f => f.n); return [n, hrs ? n / hrs : 0]; });
      });
      return {
        option: {
          ...base(), legend: many ? legend() : undefined,
          grid: { ...base().grid, top: many ? 40 : 24, right: 16 },
          tooltip: { ...base().tooltip, trigger: 'item', formatter: p => tip(p.value.toFixed(2) + ' per hour', `“${p.seriesName}” in ${p.name}`, `<br>${full(rate[p.dataIndex][p.seriesIndex][0])} times`) },
          xAxis: axis({ type: 'category', data: seasons.map(s => s.name), axisLabel: { interval: 0, rotate: narrow() && seasons.length > 5 ? 40 : 0 } }),
          yAxis: axis({ type: 'value' }),
          series: phrases.map((_, i) => ({ type: 'bar', name: labels[i], barMaxWidth: 36, data: rate.map(r => +r[i][1].toFixed(3)),
            itemStyle: { color: block(many ? pcolor(i) : css('--xp'), true) },
            label: { show: !many, position: 'top', color: css('--ink-2'), formatter: p => p.value.toFixed(1) } })),
        },
        onClick: p => { state.all = false; go(searchIn(seasons[p.dataIndex].name)); },
        table: { cols: [{ k: 'name', label: 'Season' }, ...phrases.flatMap((_, i) => [{ k: 'n' + i, label: `“${labels[i]}”`, n: true }, { k: 'r' + i, label: 'per hour', n: true, f: v => v.toFixed(2) }])],
          rows: seasons.map((s, j) => Object.fromEntries([['name', s.name], ...phrases.flatMap((_, i) => [['n' + i, rate[j][i][0]], ['r' + i, rate[j][i][1]]])])) },
      };
    } });
  else card(el, { title: 'Over the season', sub: 'Times said per week',
    build: () => weekly(lists[state.coll], phrases.map((_, i) => ({ name: labels[i], color: many ? pcolor(i) : css('--xp'),
      data: countByWeek(mine.filter(f => f.i === i).map(f => ({ d: f.v.d, n: f.n })), x => x.n) })), { type: many ? 'line' : 'bar', whole: true }) });

  const total = sum(mine, f => f.n);
  card(el, { title: 'Every moment', wide: true, sub: `${full(total)} time${total === 1 ? '' : 's'} in ${full(new Set(mine.map(f => f.v.id)).size)} episodes, newest first · click a time to jump straight to it`,
    build: () => mine.length ? { node: moments(mine, phrases) } : { empty: 'Not said in the selected episodes.' } });
}

const searchIn = coll => searchHref(state.search).replace(/^\/[^#]*/, () => {
  const s = META.seasons.find(x => x.name === coll), one = state.sel.length === 1 ? `${state.sel[0]}/` : '';
  return `/${s.slug}/${one}`;
});

/** The moments themselves, a page at a time: each page fetches just the episodes it needs. */
function moments(found, phrases) {
  const eps = new Map();       // episode id -> {s, v, want: "phrase|speaker" said in it}
  for (const { s, v, who, i } of found) {
    if (!eps.has(v.id)) eps.set(v.id, { s, v, want: new Set() });
    eps.get(v.id).want.add(`${i}|${who}`);
  }
  const queue = [...eps.values()].sort((a, b) => (b.v.d || '').localeCompare(a.v.d || '') || (b.v.ts || 0) - (a.v.ts || 0));
  const several = new Set(queue.map(x => x.s)).size > 1;
  const box = document.createElement('div'), ul = document.createElement('ul'), more = document.createElement('button');
  ul.className = 'kwic';
  more.type = 'button'; more.className = 'more';
  box.append(ul, more);
  const spare = [];            // found but not shown yet

  const read = async ({ s, v, want }) => {
    const out = [], forms = phrases.map(p => p.forms(s));
    for (const [start, text, who = v.h] of (await episode(v.id, s)).tr) {
      const toks = tokenize(text);
      forms.forEach((fs, i) => { if (want.has(`${i}|${who}`) && fs.some(f => countPhrase(toks, f))) out.push({ s, v, start, text, who, forms: fs }); });
    }
    return out;
  };
  const row = m => {
    const li = document.createElement('li'), meta = document.createElement('div'), p = document.createElement('div');
    meta.className = 'meta';
    const a = document.createElement('a'), ep = document.createElement('a');
    a.href = ytUrl(m.v.id, m.start); a.target = '_blank'; a.rel = 'noopener'; a.textContent = clock(m.start);
    ep.href = epHref(m.v.id, m.s.name); ep.textContent = m.v.t; ep.className = 'ep-link';
    meta.append(`${name(m.who)}${m.who !== m.v.h ? ` in ${name(m.v.h)}’s episode` : ''} · ${several ? m.s.name + ' · ' : ''}${m.v.d} · `, a, ' · ', ep);
    p.innerHTML = highlight(excerpt(m.text, m.forms), m.forms);
    li.append(meta, p);
    return li;
  };
  const show = async () => {
    more.disabled = true; more.textContent = 'Loading the moments…';
    try {
      while (spare.length < MOMENTS && queue.length) {
        const next = queue.slice(0, AT_ONCE), got = await Promise.all(next.map(read));
        queue.splice(0, next.length);          // only once they've arrived, so a failure can be tried again
        spare.push(...got.flat());
      }
      ul.append(...spare.splice(0, MOMENTS).map(row));
      more.hidden = !spare.length && !queue.length;
      more.textContent = queue.length ? `Show more · ${full(queue.length)} episode${queue.length === 1 ? '' : 's'} to go` : 'Show the rest';
    } catch (e) {
      console.error(e);
      more.textContent = 'Couldn’t load them. Try again';
    }
    more.disabled = false;
  };
  more.onclick = show;
  show();
  return box;
}

/** With nothing searched: each Hermit's top catchphrase, ranked by how many of their episodes it's in. */
async function catchphraseBoard(token) {
  const slugs = scope();
  const docs = await Promise.all(slugs.map(words));
  const el = reset('search-cards', token);
  if (!el) return;
  const eps = byHermit(VIDEOS);
  const items = slugs.map((s, i) => {
    const p = docs[i]?.p?.[0], n = eps[s]?.length || 0;
    return p && n && !noise(p[0]) ? { name: `${name(s)}: “${p[0]}”`, slug: s, phrase: p[0], value: 100 * p[3] / n,
      extra: `<br>in ${p[3]} of ${n} episodes · said ${full(p[2])} times` } : null;
  }).filter(Boolean);
  card(el, { title: 'Catchphrase leaderboard', wide: true,
    sub: 'Each Hermit’s most characteristic phrase and the share of their episodes it’s in · click one to search it',
    build: () => {
      const r = hbar(items, { unit: '% of episodes', decimals: 0, onSlug: false, top: 40, labelWidth: 300 });
      if (!r) return { empty: 'No catchphrases for this selection yet.' };
      const sorted = [...items].sort((a, b) => b.value - a.value);
      r.onClick = p => go(searchHref(sorted[p.dataIndex].phrase, []));
      r.table = { cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'phrase', label: 'Catchphrase', link: x => searchHref(x.phrase, []), internal: true },
        { k: 'value', label: '% of episodes', n: true, f: v => v.toFixed(0) }], rows: sorted.map(x => ({ ...x, hermit: name(x.slug) })) };
      return r;
    } });
}

function busy(msg) {
  const status = $('#search-status'), btn = $('#search-form button');
  status.hidden = !msg;
  status.lastElementChild.textContent = msg || '';
  btn.disabled = !!msg;
  btn.textContent = msg ? 'Searching…' : 'Search';
}
