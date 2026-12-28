/* Cards, tables and the chart shapes used all over. Colours: up to three selected Hermits get categorical slots
   1-3 (in selection order, so a Hermit keeps its colour while selected); otherwise one series colour, names on
   the axis. */

import { esc, slugify } from './text.js';
import { $, css, fmt, full, narrow, sum, weekOf, weeks } from './util.js';
import { FACES, META, VIDEOS, byHermit, color, comparing, name, present, rankColor, state, viewsChanged, words4 } from './store.js';
import { shareButton, shareOpts } from './share.js';
import { toggle } from './app.js';

export const charts = [];
export const PIXEL = '"Jersey 10", sans-serif', TEXT = 'Rubik, system-ui, sans-serif';

/** A colour as a block: lit along its top edge and in shadow along the bottom (or left and right, for upright bars). */
export function block(c, upright = false) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), to = (t, w) => `rgb(${[r, g, b].map(v => Math.round(v + (t - v) * w)).join(',')})`;
  const light = to(255, 0.32), dark = to(0, 0.28);
  return { type: 'linear', x: 0, y: 0, x2: upright ? 1 : 0, y2: upright ? 0 : 1,
    colorStops: [[0, light], [0.22, light], [0.22, c], [0.78, c], [0.78, dark], [1, dark]].map(([offset, color]) => ({ offset, color })) };
}

export function base() {
  return {
    backgroundColor: 'transparent', animationDuration: 300,
    textStyle: { fontFamily: TEXT, color: css('--ink-2') },
    tooltip: {
      backgroundColor: css('--tip'), borderColor: css('--tip-edge'), borderWidth: 2, padding: [8, 11],
      textStyle: { color: '#ffffff', fontSize: 14, fontFamily: TEXT }, extraCssText: 'border-radius:0;box-shadow:0 0 0 2px var(--tip)',
      confine: true,
    },
    grid: { left: 8, right: 40, top: 16, bottom: 8, containLabel: true },
  };
}

export const axis = extra => ({
  axisLine: { lineStyle: { color: css('--axis') } }, axisTick: { show: false },
  splitLine: { lineStyle: { color: css('--grid') } }, ...extra,
  axisLabel: { color: css('--muted'), hideOverlap: true, ...extra?.axisLabel },
});

/** The heatmap colour at t (0–1) along the --seq ramp, and black or white text that reads on it. */
export function cellColor(t) {
  const stops = [0, 1, 2, 3, 4].map(i => css(`--seq-${i}`)), x = Math.min(3.999, Math.max(0, t) * 4), i = Math.floor(x), f = x - i;
  const rgb = h => [1, 3, 5].map(j => parseInt(h.slice(j, j + 2), 16));
  const a = rgb(stops[i]), b = rgb(stops[i + 1]);
  return a.map((c, j) => c + (b[j] - c) * f);
}

/** Black or white, whichever has more contrast on a colour (WCAG's measure). */
export function inkOn(rgb) {
  const [r, g, b] = rgb.map(c => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#0b0b0b' : '#ffffff';
}
export const inkOnHex = h => inkOn([1, 3, 5].map(j => parseInt(h.slice(j, j + 2), 16)));

/** An axis that lists people, each with their face beside the bar. `slugs`: who's on each row (null: nobody's). */
export function faceAxis(names, slugs, extra = {}) {
  const has = slugs.some(s => s && FACES[s]);
  const rich = has ? Object.fromEntries(slugs.map((s, i) => [`f${i}`, { width: 18, height: 18, align: 'center',
    backgroundColor: s && FACES[s] ? { image: FACES[s] } : 'transparent' }])) : undefined;
  return axis({ type: 'category', inverse: true, data: names, axisLine: { show: false }, ...extra,
    axisLabel: { color: css('--ink-2'), fontSize: 13, hideOverlap: false, interval: 0, ...extra.axisLabel,
      ...(has ? { rich, formatter: (v, i) => `${v}  {f${i}|}` } : {}) } });
}
export const tip = (value, label, extra = '') => `<div class="hovercard"><b>${esc(value)}</b> ${esc(label)}${extra}</div>`;
export const legend = () => ({ top: 0, left: 0, icon: 'rect', itemWidth: 12, itemHeight: 12, textStyle: { color: css('--ink-2') } });
const VIEW_NAMES = { bar: 'Bars', line: 'Lines', scatter: 'Dots', heatmap: 'Heatmap', graph: 'Network', wordCloud: 'Word cloud', boxplot: 'Boxes', radar: 'Radar' };

/** Fit a chart to its card's new size. One laid out for its size (the network) is laid out again, or it would be squashed. */
export function refit(chart) {
  chart.resize({ animation: { duration: 0 } });
  if (chart.again) chart.setOption({ ...chart.again(), animationDuration: 0 }, true);
  chart.getZr().flush();
}

/** A card: title, subtitle, optional tools, a chart (or custom HTML) and a table view of the same numbers. */
export function card(container, spec) {
  const el = document.createElement('section');
  el.className = 'card' + (spec.wide ? ' wide' : '') + (spec.feature ? ' feature' : '');
  el.innerHTML = `<header><div><h3></h3><p class="sub"></p></div><div class="tools"></div></header>
    <div class="body"></div><div class="tablewrap" hidden></div>`;
  $('h3', el).textContent = words4(spec.title);
  el.dataset.share = slugify(words4(spec.title));
  $('.sub', el).textContent = words4(spec.sub || '');
  container.appendChild(el);
  const tools = $('.tools', el);
  for (const t of spec.tools || []) tools.appendChild(t);
  const result = spec.build(el);
  const body = $('.body', el);
  if (result?.note) $('.sub', el).append(` · ${words4(result.note)}`);
  if (!result || result.empty) {
    body.innerHTML = `<div class="empty">${esc(result?.empty || 'Nothing to show for this selection.')}</div>`;
    return;
  }
  if (result.option) {
    const div = document.createElement('div');
    div.className = 'chart';
    div.style.height = (result.height || spec.height || 360) + 'px';
    div.setAttribute('role', 'img');
    div.setAttribute('aria-label', [words4(spec.title), words4(spec.sub || ''),
      result.table ? 'The Table button shows the numbers.' : ''].filter(Boolean).join('. '));
    body.appendChild(div);
    const chart = echarts.init(div, null, { renderer: 'canvas' });
    chart.setOption(result.option);
    if (result.onClick) chart.on('click', result.onClick);
    if (result.sized) chart.again = () => spec.build(el).option;
    charts.push(chart);
  }
  if (result.html) body.insertAdjacentHTML('beforeend', result.html);
  if (result.node) body.appendChild(result.node);
  if (result.table) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Table';
    // While the table shows, the button names the view it switches back to.
    const back = result.option ? VIEW_NAMES[result.option.series?.[0]?.type] || 'Chart' : 'Chips';
    const wrap = $('.tablewrap', el);
    btn.onclick = () => {
      const on = wrap.hidden;
      if (on && !wrap.firstChild) wrap.appendChild(table(result.table));
      wrap.hidden = !on;
      body.hidden = on;
      btn.textContent = on ? back : 'Table';
      btn.title = on ? `Show the ${back.toLowerCase()} again` : 'Show the numbers as a table';
    };
    tools.appendChild(btn);
    if (result.tableOnly) { btn.click(); btn.remove(); }
  }
  if (state.ep || state.tab !== 'status') tools.appendChild(shareButton(() => shareOpts(el)));
}

/** Sortable table, a page of rows at a time. cols: [{k, label, n (numeric), f (format), link (row => url),
    internal (link stays on the page), nowrap}] */
const PAGE = 25;

function table({ cols, rows }) {
  const wrap = document.createElement('div'), t = document.createElement('table');
  const more = document.createElement('button');
  more.type = 'button'; more.className = 'more';
  more.onclick = () => { shown += 100; draw(); };
  wrap.append(t, more);
  let sortK = null, dir = -1, shown = PAGE;
  const draw = () => {
    const data = sortK == null ? rows : [...rows].sort((a, b) => {
      const x = a[sortK], y = b[sortK];
      return (x == null) - (y == null) || (typeof x === 'number' ? (x - y) : String(x).localeCompare(String(y))) * dir;
    });
    t.innerHTML = '';
    const head = t.createTHead().insertRow();
    cols.forEach((c, i) => {
      const th = document.createElement('th');
      th.scope = 'col';
      if (c.n) th.className = 'n';
      head.appendChild(th);
      if (!c.label) return;
      // A real button, so sorting works from the keyboard and is announced.
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = words4(c.label) + (sortK === c.k ? (dir < 0 ? ' ↓' : ' ↑') : '');
      th.setAttribute('aria-sort', sortK === c.k ? (dir < 0 ? 'descending' : 'ascending') : 'none');
      th.onclick = e => {
        dir = sortK === c.k ? -dir : (c.n ? -1 : 1); sortK = c.k;
        const viaButton = e.target === b;
        draw();
        if (viaButton) $('button', t.tHead.rows[0].cells[i])?.focus();     // the header was redrawn: keep the focus
      };
      th.appendChild(b);
    });
    const tb = t.createTBody();
    for (const r of data.slice(0, shown)) {
      const tr = tb.insertRow();
      for (const c of cols) {
        const td = tr.insertCell();
        td.className = [c.n && 'n', c.nowrap && 'nowrap'].filter(Boolean).join(' ');
        const val = c.f ? c.f(r[c.k], r) : (c.n ? full(r[c.k]) : r[c.k] ?? '');
        if (c.link) {
          const a = document.createElement('a');
          a.href = c.link(r); a.textContent = val;
          if (!c.internal) { a.target = '_blank'; a.rel = 'noopener'; }
          td.appendChild(a);
        } else td.textContent = val;
      }
    }
    more.hidden = data.length <= shown;
    more.textContent = `Show ${Math.min(100, data.length - shown)} more of ${full(data.length - shown)}`;
  };
  draw();
  return wrap;
}

/** Show a long list's first n items, with a button for the rest. */
export function pageList(ul, n) {
  const items = [...ul.children];
  if (items.length <= n) return ul;
  items.slice(n).forEach(li => { li.hidden = true; });
  const more = document.createElement('button');
  more.type = 'button'; more.className = 'more';
  let shown = n;
  const label = () => { more.textContent = `Show ${Math.min(n * 4, items.length - shown)} more of ${full(items.length - shown)}`; };
  more.onclick = () => {
    items.slice(shown, shown + n * 4).forEach(li => { li.hidden = false; });
    shown += n * 4;
    if (shown >= items.length) more.remove(); else label();
  };
  label();
  const box = document.createElement('div');
  box.append(ul, more);
  return box;
}

const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th');

/** Where the selected Hermits come among everyone: "Grian is 3rd of 25". `slugs`: everyone, ranked. */
export const rankNote = slugs => {
  const sel = comparing() ? state.sel.filter(s => slugs.includes(s)) : [];
  return sel.length && slugs.length > 3 ? sel.map((s, i) => `${name(s)}${i ? '' : ' is'} ${nth(slugs.indexOf(s) + 1)}`).join(', ') + ` of ${slugs.length}` : '';
};

/** Ranked horizontal bars. items: [{name, value, slug?, extra?}]
    rank: the bars are everyone this season: all are kept, and the selected Hermits stand out from the rest.
    zoom: start the axis near the smallest value (for rates that all sit in a narrow band) and show its scale.
    avg: a dashed line at the mean of the bars. */
export function hbar(items, { unit = '', top = 25, decimals, onSlug = true, valueLabel = true, zoom = false, avg = false, rank = false, labelWidth = 160,
  show = v => decimals != null ? v.toFixed(decimals) : fmt(v) } = {}) {
  items = items.filter(i => i.value > 0).sort((a, b) => b.value - a.value).slice(0, rank ? undefined : top);
  if (!items.length) return null;
  const lo = items[items.length - 1].value, hi = items[0].value;
  const step = 10 ** Math.floor(Math.log10(hi - lo || 1));
  const min = zoom && items.length > 1 ? Math.max(0, Math.floor((lo - (hi - lo) * 0.5) / step) * step) : 0;
  const mean = sum(items, i => i.value) / items.length;
  const paint = rank ? rankColor : color;
  const slugs = items.map(i => i.slug && i.name === name(i.slug) ? i.slug : null);      // not "Grian in Mumbo's"
  return {
    note: rank ? rankNote(items.map(i => i.slug)) : '',
    height: Math.max(items.length < 4 ? 40 + items.length * 32 : 160, items.length * 26 + 24) + (zoom ? 24 : 0),
    option: {
      ...base(),
      grid: { ...base().grid, left: 14, right: 6, top: avg ? 28 : 12 },
      tooltip: { ...base().tooltip, trigger: 'item', formatter: p => p.componentType === 'markLine'
        ? tip(show(p.value) + (unit ? ' ' + unit : ''), 'average')
        : tip(show(p.value) + (unit ? ' ' + unit : ''), p.name, items[p.dataIndex].extra || '') },
      // The scale's lines are the card's colour and lie over the bars, which notches them like an XP bar.
      xAxis: axis({ type: 'value', min, max: hi, z: 3, splitNumber: narrow() ? 5 : 10, axisLine: { show: false },
        axisLabel: { show: zoom, color: css('--muted'), showMaxLabel: false, formatter: v => fmt(+v.toFixed(2)) }, splitLine: { lineStyle: { color: css('--surface'), width: 2 } } }),
      yAxis: [slugs.some(Boolean) ? faceAxis(items.map(i => i.name), slugs) : axis({ type: 'category', inverse: true, data: items.map(i => i.name),
        axisLine: { show: false }, axisLabel: { color: css('--ink-2'), fontSize: 13, width: labelWidth, overflow: 'truncate', ellipsis: '…' } }),
      axis({ type: 'category', inverse: true, position: 'right', data: items.map(i => valueLabel ? show(i.value) : ''), axisLine: { show: false },
        axisLabel: { color: css('--ink'), fontFamily: PIXEL, fontSize: 19, interval: 0, hideOverlap: false } })],
      series: [{
        type: 'bar', barWidth: 12, showBackground: true, backgroundStyle: { color: css('--track') },
        data: items.map(i => ({ value: i.value, itemStyle: { color: block(i.slug ? paint(i.slug) : css('--xp')) } })),
        emphasis: { itemStyle: { opacity: 0.85 } },
        markLine: avg && items.length > 2 ? { silent: false, symbol: 'none', data: [{ xAxis: +mean.toFixed(3) }],
          lineStyle: { color: css('--ink-2'), type: 'dashed', width: 1 },
          label: { position: 'start', formatter: `avg ${show(mean)}`, color: css('--ink-2'), fontSize: 13 } } : undefined,
      }],
    },
    onClick: onSlug ? p => { const s = items[p.dataIndex]?.slug; if (s) toggle(s); } : null,
    table: { cols: [{ k: 'name', label: 'Name' }, { k: 'value', label: unit || 'Value', n: true, f: v => show(v) }], rows: items },
  };
}

/** Weekly lines. series: [{name, color, data: {week: value}}] */
export function weekly(list, series, { unit = '', cumulative = false, type = 'line', whole = false } = {}) {
  const ws = weeks(list);
  if (!ws.length) return null;
  const s = series.map(se => {
    let run = 0;
    const data = ws.map(w => { const v = se.data[w] || 0; run += v; return [w, +(cumulative ? run : v).toFixed(2)]; });
    return {
      name: se.name, type, data, showSymbol: false, symbolSize: 8, smooth: false,
      lineStyle: { width: 3, color: se.color }, itemStyle: { color: type === 'bar' ? block(se.color, true) : se.color },
      barMaxWidth: 22, barCategoryGap: '12%', emphasis: { focus: 'series' },
      labelLayout: { moveOverlap: 'shiftY' },
      endLabel: series.length > 1 && type === 'line' ? { show: true, formatter: '{a}', color: css('--ink-2') } : undefined,
    };
  });
  // Few enough to count: a line over the bars at every whole number turns each one into a block.
  const most = Math.max(4, ...s.flatMap(x => x.data.map(d => d[1]))), stack = type === 'bar' && whole && most <= 40;
  return {
    option: {
      ...base(),
      legend: series.length > 1 ? legend() : undefined,
      grid: { ...base().grid, top: series.length > 1 ? 32 : 16, right: series.length > 1 ? 64 : 24 },
      tooltip: { ...base().tooltip, trigger: 'axis', axisPointer: { type: type === 'bar' ? 'shadow' : 'line', lineStyle: { color: css('--axis') } },
        formatter: ps => `<div class="hovercard">Week of ${esc(ps[0].value[0])}` + ps.map(p =>
          `<br><span style="display:inline-block;width:10px;height:10px;background:${series[p.seriesIndex].color};vertical-align:middle;margin-right:6px"></span><b>${esc(full(p.value[1]))}</b> ${esc(p.seriesName)}`).join('') + '</div>' },
      xAxis: axis({ type: 'time', splitLine: { show: false } }),
      yAxis: axis({ type: 'value', name: unit, minInterval: whole ? 1 : 0, nameTextStyle: { color: css('--muted'), align: 'left' },
        ...(stack ? { interval: 1, max: most, z: 3, splitLine: { lineStyle: { color: css('--surface'), width: 2 } },
          axisLabel: { formatter: v => v % (most > 12 ? 5 : most > 5 ? 2 : 1) ? '' : v } } : { axisLabel: { formatter: v => fmt(v) } }) }),
      series: s,
    },
    table: {
      cols: [{ k: 'week', label: 'Week of' }, ...series.map((se, i) => ({ k: 's' + i, label: se.name, n: true }))],
      rows: ws.map((w, j) => Object.fromEntries([['week', w], ...s.map((se, i) => ['s' + i, se.data[j][1]])])),
    },
  };
}

/** Series for "per Hermit when comparing, else one total". f(videoList) -> {week: value} */
export function perHermitSeries(list, f, totalName) {
  if (comparing()) {
    const g = byHermit(list);
    return state.sel.filter(s => g[s]).map(s => ({ name: name(s), color: color(s), data: f(g[s]) }));
  }
  return [{ name: totalName, color: css('--xp'), data: f(list) }];
}

export const countByWeek = (list, val = () => 1) => { const m = {}; for (const v of list) if (v.d) m[weekOf(v.d)] = (m[weekOf(v.d)] || 0) + val(v); return m; };

/** Everyone's spread of a number over their episodes; the selected Hermits stand out. */
export function boxplot(f, unit) {
  const g = byHermit(VIDEOS);
  const rows = present().filter(s => g[s]?.length).map(s => {
    const xs = g[s].map(f).filter(x => x > 0).sort((a, b) => a - b);
    const q = p => { const i = (xs.length - 1) * p, lo = Math.floor(i); return xs[lo] + (xs[Math.ceil(i)] - xs[lo]) * (i - lo); };
    return { slug: s, name: name(s), min: xs[0], q1: q(0.25), med: q(0.5), q3: q(0.75), max: xs[xs.length - 1] };
  }).sort((a, b) => b.med - a.med);
  if (!rows.length) return null;
  return {
    note: rankNote(rows.map(r => r.slug)),
    height: Math.max(160, rows.length * 24 + 60),
    option: {
      ...base(),
      grid: { ...base().grid, bottom: 28 },      // room for the axis name under the axis, where it can't be cut off
      tooltip: { ...base().tooltip, trigger: 'item', formatter: p => { const r = rows[p.dataIndex]; return tip(r.med.toFixed(0) + ' ' + unit, `median · ${r.name}`, `<br>middle half ${r.q1.toFixed(0)}–${r.q3.toFixed(0)}<br>range ${r.min.toFixed(0)}–${r.max.toFixed(0)}`); } },
      xAxis: axis({ type: 'value', name: unit, nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: css('--muted') } }),
      yAxis: faceAxis(rows.map(r => r.name), rows.map(r => r.slug)),
      series: [{ type: 'boxplot', boxWidth: [6, 12], data: rows.map(r => ({ value: [r.min, r.q1, r.med, r.q3, r.max],
        itemStyle: { color: rankColor(r.slug) === css('--dim') ? 'transparent' : css('--mark'), borderColor: rankColor(r.slug), borderWidth: 2 } })) }],
    },
    onClick: p => toggle(rows[p.dataIndex].slug),
    table: { cols: [{ k: 'name', label: 'Hermit' }, { k: 'min', label: 'Shortest', n: true }, { k: 'q1', label: '25%', n: true }, { k: 'med', label: 'Median', n: true },
      { k: 'q3', label: '75%', n: true }, { k: 'max', label: 'Longest', n: true }], rows },
  };
}

/** A dated chart's marker for the day YouTube changed what a view is, when the season spans it. */
export const viewsMark = () => viewsChanged() ? { markLine: { silent: true, symbol: 'none', data: [{ xAxis: META.views_changed }],
  lineStyle: { color: css('--ink-2'), type: 'dashed', width: 1 },
  label: { formatter: 'counting changed', position: 'end', color: css('--ink-2'), fontSize: 11 } } } : {};

export const viewsNote = () => viewsChanged() ? ` · since ${new Date(META.views_changed + 'T00:00:00Z').toLocaleDateString('en-GB',
  { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })} YouTube counts a view from the first frame, so newer episodes show more` : '';
