/* The Seasons tab: the same Hermits, season after season. The numbers are worked out by the build
   (hermitstats/summary.py, data/history.json). */

import { css, full, narrow } from './util.js';
import {
  H, META, color, comparing, historyData, name, scope, seriesSeasons, state, voiceSplit,
} from './store.js';
import { axis, base, card, legend, tip } from './charts.js';
import { reset, toggle } from './app.js';

const MEASURES = [
  ['wpm', 'Speaking pace', 'Words per minute of their own episodes', 0],
  ['n', 'Episodes', 'Episodes uploaded in each season', 0],
  ['len', 'Episode length', 'Minutes per episode, on average', 0],
  ['h', 'Hours of footage', 'All their episodes together', 0],
  ['r', 'Vocabulary richness', 'Different words per 100, averaged over every 500-word stretch', 1],
  ['f', 'Filler words', 'Um, uh, like, you know… per 1,000 words', 1],
  ['v', 'Views per episode', 'The median episode of each season', 0],
];

export async function seasonsTab(token) {
  const all = await historyData();
  const el = reset('seasons-cards', token);
  if (!el) return;
  const ss = seriesSeasons().filter(s => all[s.name]), names = ss.map(s => s.name);
  if (ss.length < 2) { card(el, { title: 'Season by season', build: () => ({ empty: 'There’s only one season to show so far.' }) }); return; }
  const chosen = comparing() || state.sel.length > 0;
  // Everyone who was there for at least two of them: a line needs two ends.
  const everyone = Object.keys(H).filter(h => names.filter(n => all[n][h]).length > 1);
  const mean = (n, k) => { const xs = Object.values(all[n]).map(x => x[k]).filter(x => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const unsplit = names.filter(n => !voiceSplit(n));
  const caveat = { wpm: unsplit.length && unsplit.length < names.length
    ? ` · ${new Intl.ListFormat('en-GB').format(unsplit)} ${unsplit.length > 1 ? 'aren’t' : 'isn’t'} split by voice, so guests’ words count too` : '',
  v: META.views_changed ? ' · views since August 2026 are counted more generously' : '' };

  for (const [k, title, sub, decimals] of MEASURES) card(el, { title: `${title}, season by season`, sub: sub + (caveat[k] || ''),
    build: () => {
      const lines = (chosen ? scope() : everyone).filter(h => names.some(n => all[n][h]?.[k] != null));
      if (!lines.length) return null;
      const show = v => v == null ? '—' : v >= 1000 ? full(Math.round(v)) : v.toFixed(decimals);
      const value = (h, n) => all[n][h]?.[k] ?? null;
      const last = names.at(-1);
      return {
        height: 300,
        option: {
          ...base(), legend: chosen ? { ...legend(), data: [...(lines.length <= 3 ? lines.map(name) : []), 'Average'] } : undefined,
          grid: { ...base().grid, top: chosen ? 36 : 16, right: narrow() ? 24 : 72 },
          tooltip: { ...base().tooltip, trigger: 'item', formatter: p => tip(show(p.value), p.seriesName, `<br>${p.name}`) },
          xAxis: axis({ type: 'category', data: names, boundaryGap: false, axisLabel: { interval: 0, rotate: names.length > 5 ? 35 : 0, formatter: n => narrow() ? n.replace('Season ', 'S') : n } }),
          yAxis: axis({ type: 'value', scale: k !== 'n' && k !== 'h', axisLabel: { formatter: v => v >= 1e6 ? v / 1e6 + 'M' : v >= 1e3 ? v / 1e3 + 'k' : v } }),
          series: [
            ...lines.map(h => ({ type: 'line', name: name(h), labelLayout: { moveOverlap: 'shiftY' }, data: names.map(n => value(h, n)), connectNulls: false,
              symbol: 'circle', symbolSize: chosen ? 8 : 5, showSymbol: true, z: chosen ? 3 : 2,
              lineStyle: { width: chosen ? 2.5 : 1.2, color: chosen ? color(h) : css('--dim') }, itemStyle: { color: chosen ? color(h) : css('--dim') },
              emphasis: { focus: 'series', lineStyle: { width: 3, color: chosen ? color(h) : css('--s1') }, itemStyle: { color: chosen ? color(h) : css('--s1') } },
              endLabel: { show: chosen && !narrow() && lines.length <= 6 && value(h, last) != null, formatter: '{a}', color: css('--ink-2') } })),
            { type: 'line', name: 'Average', labelLayout: { moveOverlap: 'shiftY' }, data: names.map(n => { const m = mean(n, k); return m == null ? null : +m.toFixed(2); }), symbol: 'none', z: 4,
              lineStyle: { width: 2, type: 'dashed', color: chosen ? css('--muted') : css('--s1') }, itemStyle: { color: chosen ? css('--muted') : css('--s1') },
              endLabel: { show: !narrow(), formatter: 'Average', color: css('--ink-2') } },
          ],
        },
        onClick: p => { const h = lines[p.seriesIndex]; if (h && all[state.coll]?.[h]) toggle(h); },
        table: { cols: [{ k: 'hermit', label: 'Hermit' }, ...names.map((n, i) => ({ k: 's' + i, label: n, n: true, f: show }))],
          rows: lines.map(h => Object.fromEntries([['hermit', name(h)], ...names.map((n, i) => ['s' + i, value(h, n)])])) },
      };
    } });

  if (chosen) for (const h of scope()) card(el, { title: `${name(h)} through the seasons`, wide: true,
    sub: 'The words and phrase that set them apart from the others, and who they talk about and with most',
    build: () => {
      const who = x => x ? `${name(x[0])} (${full(x[1])})` : '—';
      const rows = names.filter(n => all[n][h]).reverse().map(n => {
        const x = all[n][h];
        return { s: n, x: x.x.join(', ') || '—', p: x.p ? `“${x.p[0]}”` : '—', about: who(x.about), by: who(x.by), with: who(x.with) };
      });
      return { tableOnly: true, table: { cols: [{ k: 's', label: 'Season', nowrap: true }, { k: 'x', label: 'Signature words' }, { k: 'p', label: 'Catchphrase' },
        { k: 'about', label: 'Talks about most' }, { k: 'by', label: 'Talked about by' }, { k: 'with', label: 'Talks with most' }], rows } };
    } });
  else card(el, { title: 'Friendships through the seasons', wide: true, sub: `Who each Hermit talks about most, every season · select a Hermit for their words and catchphrases`,
    build: () => ({ tableOnly: true, table: { cols: [{ k: 'hermit', label: 'Hermit' }, ...names.map((n, i) => ({ k: 's' + i, label: n, f: v => v ?? '—' }))],
      rows: everyone.sort((a, b) => name(a).localeCompare(name(b))).map(h => Object.fromEntries([['hermit', name(h)],
        ...names.map((n, i) => ['s' + i, all[n][h] ? name(all[n][h].about?.[0]) ?? '—' : null])])) } }) });
}
