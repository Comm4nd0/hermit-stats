/* One episode's page. */

import { esc, tokenize } from './text.js';
import { $, clock, css, fmt, longDate, sum, ytUrl } from './util.js';
import {
  H, META, TAB_NAMES, VIDEOS, color, epHref, episode, likeRate, name, sameViews, searchHref, state, words4,
} from './store.js';
import { axis, base, card, hbar, pageList, tip } from './charts.js';
import { tileHTML } from './share.js';
import { reset, update } from './app.js';

export async function episodePage(token) {
  const v = VIDEOS.find(x => x.id === state.ep);
  const { tr: chunks, ...extra } = await episode(v.id);
  const el = reset('episode-cards', token);
  if (!el) return;
  const coll = state.coll;
  const mine = VIDEOS.filter(x => x.h === v.h).sort((a, b) => (a.d || '').localeCompare(b.d || '') || (a.ts || 0) - (b.ts || 0));
  const i = mine.indexOf(v), prev = mine[i - 1], next = mine[i + 1];
  const h = H[v.h], mins = v.dur / 60;
  const src = { 'auto-captions': 'auto-captions', 'manual-captions': 'creator’s captions', whisper: 'Whisper transcript' }[v.src] || v.src;

  const head = $('#episode-head');
  head.innerHTML = `<div class="ep-nav"><button type="button" class="ghost" id="ep-back">← ${esc(TAB_NAMES[state.tab] || 'Back')}</button>
      <span class="ep-step">${prev ? `<a href="${esc(epHref(prev.id))}" title="${esc(prev.t)}">← Previous</a>` : ''}
      ${next ? `<a href="${esc(epHref(next.id))}" title="${esc(next.t)}">Next →</a>` : ''}</span></div>
    <div class="ep-title">${h.avatar ? `<img src="${esc(h.avatar)}" alt="">` : ''}
      <div><h2>${esc(v.t)}</h2>
      <p class="muted small">${esc(h.short)} · ${esc(coll)}${v.ep ? ` · episode ${v.ep}` : ''} · ${esc(longDate(v.d))} · ${Math.round(mins)} min · ${esc(src)}</p></div>
      <a class="watch" href="${esc(ytUrl(v.id))}" target="_blank" rel="noopener">Watch on YouTube</a></div>`;
  $('#ep-back').onclick = () => { state.ep = null; update(); };

  // Each number next to this Hermit's usual for the season.
  const avg = (f, among = mine) => { const xs = among.map(f).filter(x => x != null && isFinite(x)); return xs.length ? sum(xs, x => x) / xs.length : null; };
  const named = x => sum(Object.values(x.m), c => c);
  const alike = mine.filter(x => sameViews(x, v));       // views are only compared with ones counted the same way
  const tiles = [
    ['Words spoken', x => x.w, fmt], ['Words per minute', x => x.wpm, n => n.toFixed(0)],
    ['Vocabulary richness', x => x.r != null ? 100 * x.r : null, n => n.toFixed(1)], ['Minutes', x => x.dur / 60, n => n.toFixed(0)],
    [words4('Mentions of other Hermits'), named, fmt], ['Views', x => x.v, fmt, alike], ['Likes per 1k views', likeRate, n => n.toFixed(1), alike],
  ];
  $('#episode-tiles').innerHTML = tiles.map(([k, f, show, among = mine]) => {
    const val = f(v), usual = among.length > 2 ? avg(f, among) : null;
    let cmp = '';
    if (val != null && usual) {
      const d = 100 * (val - usual) / usual;
      cmp = Math.abs(d) < 5 ? 'about usual' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(0)}% vs usual`;
    }
    return tileHTML(k, val == null ? '—' : show(val), cmp ? `<div class="cmp small muted" title="${esc(h.short)}’s average this season${among.length < mine.length ? ` among episodes ${v.d < META.views_changed ? 'before' : 'since'} YouTube changed how it counts views` : ''}: ${esc(usual == null ? '—' : show(usual))}">${esc(cmp)}</div>` : '');
  }).join('');

  card(el, { title: 'Who’s named, and when', wide: true, sub: 'Each dot is a time another Hermit is named · click one to watch from there' +
      (extra.mt.some(m => m[2]) ? ` · dots in the second colour: named by someone other than ${h.short}` : ''),
    build: () => {
      const counts = {};
      for (const [, s] of extra.mt) if (H[s]) counts[s] = (counts[s] || 0) + 1;
      const cats = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
      if (!cats.length) return { empty: words4('No other Hermit is named in this episode.') };
      const pts = extra.mt.filter(([, s]) => H[s]);
      return {
        height: Math.max(160, cats.length * 30 + 60),
        option: {
          ...base(),
          grid: { ...base().grid, right: 24, bottom: 24 },
          tooltip: { ...base().tooltip, trigger: 'item', formatter: p => tip(name(p.data.s), `at ${clock(p.data.t)}`,
            p.data.by ? `<br>named by ${esc(H[p.data.by] ? name(p.data.by) : 'an unknown voice')}` : '') },
          xAxis: axis({ type: 'value', min: 0, max: Math.ceil(mins), name: 'minutes', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: css('--muted') } }),
          yAxis: axis({ type: 'category', inverse: true, data: cats.map(s => `${name(s)} (${counts[s]})`), axisLine: { show: false }, axisLabel: { color: css('--ink-2') }, splitLine: { show: true, lineStyle: { color: css('--grid') } } }),
          series: [{ type: 'scatter', symbol: 'rect', symbolSize: 11, itemStyle: { color: css('--s1'), opacity: 0.8, borderColor: css('--surface'), borderWidth: 1.5 },
            data: pts.map(([t, s, by]) => ({ value: [+(t / 60).toFixed(2), cats.indexOf(s)], t, s, by,
              itemStyle: by ? { color: css('--s2') } : undefined })) }],
        },
        onClick: p => window.open(ytUrl(v.id, p.data.t), '_blank', 'noopener'),
        table: { cols: [{ k: 'name', label: 'Hermit' }, { k: 'n', label: 'Times named', n: true }, { k: 'first', label: 'First at' }, { k: 'last', label: 'Last at' }],
          rows: cats.map(s => { const ts = pts.filter(p => p[1] === s).map(p => p[0]); return { name: name(s), n: counts[s], first: clock(ts[0]), last: clock(ts[ts.length - 1]) }; }) },
      };
    } });

  if (v.sp) card(el, { title: 'Who’s talking', sub: 'Minutes of speech by each voice, told apart by how they sound · unknown: a voice that matched no Hermit (a guest, music, a mob) or too short to tell',
    build: () => hbar(Object.entries(v.sp).map(([s, t]) => ({ name: H[s] ? name(s) : 'Unknown voice', slug: H[s] ? s : null, value: +(t / 60).toFixed(1) })),
      { unit: 'minutes', decimals: 1, onSlug: false }) });

  // In a collab, who opens and who closes.
  const voiced = chunks.map(([, , who = v.h]) => who).filter(s => H[s]);
  const collab = v.sp && Object.keys(v.sp).filter(s => H[s] && v.sp[s] >= 20).length > 1 && voiced.length;
  if (v.sp) card(el, { title: 'Who’s talking when', wide: true, sub: 'Each bar is a stretch of one voice talking · click one to watch from there' +
      (collab ? ` · first word: ${name(voiced[0])}, last word: ${name(voiced[voiced.length - 1])}` : ''),
    build: () => {
      const spans = [];   // [voice, start s, end s], a voice's neighbouring stretches joined up
      chunks.forEach(([t, , who = v.h], i) => {
        const end = Math.min(chunks[i + 1]?.[0] ?? t + 20, t + 30), last = spans[spans.length - 1];
        if (last && last[0] === who && t - last[2] <= 5) last[2] = end;
        else spans.push([who, t, end]);
      });
      const lanes = Object.keys(v.sp).sort((a, b) => (b === v.h) - (a === v.h) || (a === '?') - (b === '?') || v.sp[b] - v.sp[a])
        .filter(s => spans.some(x => x[0] === s));
      if (!lanes.length) return null;
      const fill = s => s === v.h ? css('--s1') : H[s] ? css('--s2') : css('--muted');
      const label = s => H[s] ? name(s) : 'Unknown voice';
      return {
        height: lanes.length * 32 + 60,
        option: {
          ...base(),
          grid: { ...base().grid, right: 24, bottom: 24 },
          tooltip: { ...base().tooltip, trigger: 'item', formatter: p => tip(label(lanes[p.value[0]]), `${clock(p.data.t)}–${clock(p.data.e)}`) },
          xAxis: axis({ type: 'value', min: 0, max: Math.ceil(mins), name: 'minutes', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: css('--muted') } }),
          yAxis: axis({ type: 'category', inverse: true, data: lanes.map(label), axisLine: { show: false }, axisLabel: { color: css('--ink-2') } }),
          series: [{ type: 'custom',
            renderItem: (params, api) => {
              const [x0, y] = api.coord([api.value(1), api.value(0)]), [x1] = api.coord([api.value(2), api.value(0)]);
              const hh = api.size([0, 1])[1] * 0.6;
              return { type: 'rect', shape: { x: x0, y: y - hh / 2, width: Math.max(1.5, x1 - x0), height: hh }, style: { fill: api.visual('color') } };
            },
            encode: { x: [1, 2], y: 0 },
            data: spans.map(([s, t, e]) => ({ value: [lanes.indexOf(s), t / 60, e / 60], t, e, itemStyle: { color: fill(s) } })).filter(d => d.value[0] >= 0) }],
        },
        onClick: p => window.open(ytUrl(v.id, p.data.t), '_blank', 'noopener'),
        table: { cols: [{ k: 'who', label: 'Voice' }, { k: 'from', label: 'From' }, { k: 'to', label: 'To' }],
          rows: spans.map(([s, t, e]) => ({ who: label(s), from: clock(t), to: clock(e) })) },
      };
    } });

  card(el, { title: 'Pace through the episode', sub: `Words per minute, two minutes at a time · dashed line: ${h.short}’s average this season`,
    build: () => {
      const bins = [];
      for (const [t, text] of chunks) { const b = Math.floor(t / 120); bins[b] = (bins[b] || 0) + tokenize(text).length; }
      if (!bins.length) return null;
      const data = [...bins].map((n, b) => [b * 2, +((n || 0) / 2).toFixed(0)]);
      const usual = avg(x => x.wpm);
      return {
        option: {
          ...base(),
          tooltip: { ...base().tooltip, trigger: 'axis', formatter: ps => tip(ps[0].value[1] + ' words / min', `from ${ps[0].value[0]}:00`) },
          xAxis: axis({ type: 'value', min: 0, name: 'minutes', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: css('--muted') } }),
          yAxis: axis({ type: 'value' }),
          series: [{ type: 'line', data, showSymbol: false, step: 'end', lineStyle: { width: 2, color: color(v.h) }, itemStyle: { color: color(v.h) },
            markLine: usual ? { symbol: 'none', silent: true, data: [{ yAxis: +usual.toFixed(0) }], lineStyle: { color: css('--ink-2'), type: 'dashed', width: 1 },
              label: { formatter: `avg ${usual.toFixed(0)}`, color: css('--ink-2'), fontSize: 11 } } : undefined }],
        },
        table: { cols: [{ k: 'from', label: 'From' }, { k: 'wpm', label: 'Words / min', n: true }], rows: data.map(([m, w]) => ({ from: `${m}:00`, wpm: w })) },
      };
    } });

  card(el, { title: 'Words that stand out', sub: `Said far more here than in ${h.short}’s other ${coll} episodes · click one to search it`,
    build: () => {
      if (!extra.x.length) return { empty: 'Nothing stands out from their other episodes.' };
      return { html: `<div class="phrases">${extra.x.map(([w, , c]) => `<a class="w" href="${esc(searchHref(w, [v.h]))}" title="said ${c} times">${esc(w)}</a>`).join('')}</div>`,
        table: { cols: [{ k: 'w', label: 'Word' }, { k: 'c', label: 'Times said', n: true }, { k: 'z', label: 'Distinctiveness (z)', n: true }],
          rows: extra.x.map(([w, z, c]) => ({ w, z, c })) } };
    } });

  card(el, { title: 'Transcript', wide: true, sub: `${src[0].toUpperCase() + src.slice(1)}, in 20-second stretches${v.sp ? ', named by who’s talking' : ''} · click a time to watch from there`,
    build: () => {
      if (!chunks.length) return null;
      const ul = document.createElement('ul');
      ul.className = 'kwic transcript';
      let prev = v.h;
      for (const [t, text, who = v.h] of chunks) {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = ytUrl(v.id, t); a.target = '_blank'; a.rel = 'noopener'; a.textContent = clock(t); a.className = 'meta';
        li.append(a, ' ');
        if (who !== prev) {      // name the voice whenever it changes
          const b = document.createElement('b');
          b.textContent = (H[who] ? name(who) : 'Unknown voice') + ': ';
          li.append(b);
          prev = who;
        }
        li.append(text);
        ul.appendChild(li);
      }
      return { node: pageList(ul, 60) };
    } });
}
