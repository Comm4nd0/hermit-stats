/* The tabs: one function each, drawing its cards for the current selection. */

import { countPhrase, esc, excerpt, highlight, tokenize } from './text.js';
import { $, clock, css, fmt, full, hours, loadImage, longDate, narrow, sum, ytUrl } from './util.js';
import {
  H, MAX_COMPARE, META, VIDEOS, VISIT, added, byHermit, color, comparing, epHref, hashFor, lastSeason, name,
  openEpisode, people, present, scope, searchHref, season, seasonTeams, seasonVideos, state, transcripts, vids,
  words, words4,
} from './store.js';
import {
  aggregateWords, guestWords, hermitMetrics, lexTotals, mentionsBy, namings, pace, pick, talksWith,
} from './stats.js';
import {
  axis, base, boxplot, card, cellColor, countByWeek, hbar, inkOn, legend, pageList, perHermitSeries, tip, weekly,
} from './charts.js';
import { shareCard, tileHTML } from './share.js';
import { statusPage } from './status.js';
import { renderToken, reset, selectTeam, toggle, update } from './app.js';

export const TABS = {
  async overview(token) {
    const list = vids();
    const tiles = $('#tiles');
    const secs = sum(list, v => v.dur), sc = new Set(scope());
    // Their own episodes' words, plus what they say in other Hermits' episodes: the same total as the Words tab.
    const w = sum(list, v => v.w) + sum(Object.entries(guestWords()), ([s, n]) => sc.has(s) ? n : 0);
    const mentions = sum(list, v => sum(Object.values(v.m), x => x));
    const wpm = pace(list);
    const t = [
      ['Episodes', fmt(list.length)], ['Hours of footage', fmt(Math.round(hours(secs)))], ['Words spoken', fmt(w)],
      ['Words per minute', wpm ? wpm.toFixed(0) : '—'], ['Views', fmt(sum(list, v => v.v))],
      ['Likes', fmt(sum(list, v => v.l))], [words4('Times another Hermit is named'), fmt(mentions)],
    ];
    const sharing = comparing() ? state.sel.filter(s => present().includes(s)) : [];
    const [docs, faces] = await Promise.all([Promise.all(sharing.map(words)), Promise.all(sharing.map(s => loadImage(H[s].avatar)))]);
    const el = reset('overview-cards', token);
    if (!el) return;
    tiles.innerHTML = t.map(([k, v]) => tileHTML(k, v)).join('');

    const news = whatsNew();
    if (news) card(el, { title: news.title, sub: news.sub, wide: true, feature: true, build: () => ({ html: news.html }) });
    if (sharing.length) {
      card(el, { title: sharing.length === 1 ? 'Share card' : 'Share cards', wide: true,
        sub: `${state.coll} in one picture, for Reddit, Discord or anywhere else`,
        build: () => {
          const wrap = document.createElement('div');
          wrap.className = 'shares';
          sharing.forEach((s, i) => wrap.appendChild(shareCard(s, docs[i], faces[i])));
          return { node: wrap };
        } });
    }

    card(el, { title: 'Episodes per week', sub: comparing() ? 'Selected Hermits' : 'Uploads in this season, all selected Hermits combined',
      build: () => weekly(list, perHermitSeries(list, l => countByWeek(l), 'Episodes'), { type: 'bar', whole: true }) });
    card(el, { title: 'Words spoken over the season', sub: 'Running total of words in transcripts',
      build: () => weekly(list, perHermitSeries(list, l => countByWeek(l, v => v.w), 'Words'), { cumulative: true }) });
    const m = hermitMetrics();
    card(el, { title: 'Hours of footage', sub: 'Total episode length by Hermit · click a bar to select',
      build: () => hbar(pick(m, 'hours'), { unit: 'hours', decimals: 1 }) });
    card(el, { title: 'Episode length', sub: 'Minutes per episode: the box spans the middle half, the line is the median',
      build: () => boxplot(scope(), v => v.dur / 60, 'minutes') });
    card(el, { title: 'Total views', sub: 'Across this season’s episodes',
      build: () => hbar(pick(m, 'views'), { unit: 'views' }) });
    const teams = seasonTeams();
    if (teams.length) {
      card(el, { title: 'Teams', sub: 'Average views per episode for each team’s members · click a bar to select the team',
        build: () => {
          const g = byHermit(VIDEOS);
          const rows = teams.map(([t, members]) => {
            const l = members.flatMap(s => g[s] || []), secs = sum(l, v => v.dur);
            return { name: t, members, value: l.length ? sum(l, v => v.v) / l.length : 0, eps: l.length, hours: hours(secs), wpm: pace(l) || 0 };
          });
          const r = hbar(rows, { unit: 'views per episode', onSlug: false });
          if (!r) return r;
          const sorted = rows.filter(x => x.value > 0).sort((a, b) => b.value - a.value);
          r.onClick = p => selectTeam(sorted[p.dataIndex].members);
          r.table = { cols: [{ k: 'name', label: 'Team' }, { k: 'eps', label: 'Episodes', n: true }, { k: 'hours', label: 'Hours', n: true, f: v => v.toFixed(0) },
            { k: 'value', label: 'Views / episode', n: true, f: v => fmt(v) }, { k: 'wpm', label: 'Words / min', n: true, f: v => v.toFixed(0) }], rows: sorted };
          return r;
        } });
    }
    card(el, { title: 'Upload days', sub: 'Which weekday episodes come out (UTC)',
      build: () => {
        const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const c = Object.fromEntries(days.map(d => [d, 0]));
        for (const v of list) if (v.d) c[days[(new Date(v.d + 'T00:00:00Z').getUTCDay() + 6) % 7]]++;
        return hbar(days.map(d => ({ name: d, value: c[d] })), { unit: 'episodes', onSlug: false });
      } });
  },

  async words(token) {
    const agg = await aggregateWords(scope());
    const everyone = present(), all = await Promise.all(everyone.map(words));
    const docOf = Object.fromEntries(everyone.map((s, i) => [s, all[i]]));
    const el = reset('words-cards', token);
    if (!el) return;
    const list = vids();
    card(el, { title: 'Most-used words', sub: `${fmt(agg.n)} words spoken · common words like “the” and “really” left out`, wide: true, height: 420,
      build: () => agg.w.length ? {
        option: {
          ...base(),
          tooltip: { ...base().tooltip, formatter: p => tip(full(p.value), p.name) },
          series: [{
            type: 'wordCloud', shape: 'square', gridSize: 8, sizeRange: [14, 84], rotationRange: [0, 0],
            width: '100%', height: '100%', drawOutOfBound: false, layoutAnimation: true,
            textStyle: { fontFamily: 'system-ui, sans-serif', fontWeight: 600,
              color: p => [css('--seq-4'), css('--seq-3'), css('--seq-2')][Math.min(2, Math.floor(p.dataIndex / 20))] },
            emphasis: { textStyle: { color: css('--s2') } },
            data: agg.w.slice(0, 120).map(([name, value]) => ({ name, value })),
          }],
        },
        table: { cols: [{ k: 'name', label: 'Word' }, { k: 'value', label: 'Times said', n: true }], rows: agg.w.map(([name, value]) => ({ name, value })) },
      } : null });
    card(el, { title: 'Top words', build: () => hbar(agg.w.map(([name, value]) => ({ name, value })), { unit: 'times', onSlug: false }) });
    card(el, { title: 'Top two-word phrases', sub: 'Repeated sounds like “da da” left out', build: () => hbar(agg.b.map(([name, value]) => ({ name, value })), { unit: 'times', onSlug: false, top: 20 }) });
    card(el, { title: 'Top three-word phrases', wide: true, sub: 'Repeated sounds like “da da da” left out', build: () => hbar(agg.t.map(([name, value]) => ({ name, value })), { unit: 'times', onSlug: false, top: 20 }) });

    card(el, { title: 'Signature words', wide: true,
      sub: 'Words each Hermit uses far more than the others this season (log-odds against everyone else)',
      build: () => {
        const rows = [];
        const html = scope().map(s => {
          const d = docOf[s];
          const xs = (d?.x || []).slice(0, 14);
          for (const [w, z, c] of xs) rows.push({ hermit: name(s), word: w, z, c });
          const img = H[s].avatar ? `<img src="${esc(H[s].avatar)}" alt="">` : '';
          return `<div class="sig"><h4>${img}${esc(H[s].short)}</h4>${xs.map(([w, z, c]) => `<span class="w" title="said ${c} times">${esc(w)}</span>`).join('')}</div>`;
        }).join('');
        return { html: `<div class="sigs">${html}</div>`,
          table: { cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'word', label: 'Word' }, { k: 'c', label: 'Times said', n: true }, { k: 'z', label: 'Distinctiveness (z)', n: true }], rows } };
      } });

    card(el, { title: 'Catchphrases', wide: true,
      sub: 'Phrases each Hermit says far more than the others, in the most of their episodes · click one to search it',
      build: () => {
        const rows = [];
        const html = scope().map(s => {
          const d = docOf[s];
          const ps = (d?.p || []).slice(0, 8);
          for (const [p, z, c, n] of ps) rows.push({ hermit: name(s), phrase: p, c, n, z });
          const img = H[s].avatar ? `<img src="${esc(H[s].avatar)}" alt="">` : '';
          return `<div class="sig"><h4>${img}${esc(H[s].short)}</h4>${ps.map(([p, , c, n]) =>
            `<a class="w" href="${esc(searchHref(p, []))}" title="said ${c} times, in ${n} episodes">${esc(p)}</a>`).join('') || '<span class="muted small">None yet</span>'}</div>`;
        }).join('');
        return { html: `<div class="sigs">${html}</div>`,
          table: { cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'phrase', label: 'Phrase' }, { k: 'n', label: 'Episodes', n: true }, { k: 'c', label: 'Times said', n: true }, { k: 'z', label: 'Distinctiveness (z)', n: true }], rows } };
      } });

    const groupSel = document.createElement('select');
    groupSel.setAttribute('aria-label', 'Vocabulary');
    groupSel.innerHTML = Object.keys(META.lexicon).map(g => `<option${g === state.lex ? ' selected' : ''}>${esc(g)}</option>`).join('');
    groupSel.onchange = () => { state.lex = groupSel.value; update(); };
    card(el, { title: `Vocabulary: ${state.lex}`, sub: 'Times each term is said', tools: [groupSel],
      build: () => hbar(Object.entries(lexTotals(list, state.lex)).map(([name, value]) => ({ name, value })), { unit: 'times', onSlug: false }) });
    card(el, { title: `${state.lex}, by Hermit`, sub: 'Per 10,000 words spoken, so long and short seasons compare fairly',
      build: () => {
        const g = byHermit(list);
        return hbar(Object.entries(g).map(([s, l]) => {
          const n = sum(Object.values(lexTotals(l, state.lex)), x => x), w = sum(l, v => v.w);
          return { name: name(s), slug: s, value: w ? 1e4 * n / w : 0, extra: `<br>${full(n)} times in ${full(w)} words` };
        }), { unit: 'per 10k words', decimals: 1 });
      } });
  },

  async interactions(token) {
    // The season before, to compare with when both are split by voice.
    const before = VIDEOS.some(v => v.sp) ? lastSeason() : null;
    const then = before ? await seasonVideos(before).catch(() => null) : null;
    const el = reset('interactions-cards', token);
    if (!el) return;
    const all = VIDEOS, list = vids(), ps = present(), sel = new Set(state.sel);
    const g = byHermit(all);
    const hrs = Object.fromEntries(Object.entries(g).map(([s, l]) => [s, hours(sum(l, v => v.dur))]));
    const pair = {};   // "a>b" -> times a names b (in a's episodes, or heard in someone else's)
    for (const [by, k, c] of namings(all)) if (H[k] && H[by]) pair[by + '>' + k] = (pair[by + '>' + k] || 0) + c;

    card(el, { title: 'Who talks about whom', wide: true, height: 560,
      sub: 'Each Hermit’s three most-named connections (all of them for selected Hermits). Line thickness = how often the two name each other on camera; circle size = how often a Hermit is named. ' + (narrow() ? 'Tap to select.' : 'Drag to rearrange, click to select.'),
      build: () => {
        const nodesSet = new Set(ps);
        for (const k of Object.keys(pair)) { const b = k.split('>')[1]; if (H[b]) nodesSet.add(b); }
        const received = {};
        for (const [k, c] of Object.entries(pair)) { const b = k.split('>')[1]; received[b] = (received[b] || 0) + c; }
        const und = {};
        for (const [k, c] of Object.entries(pair)) { const [a, b] = k.split('>'); const key = [a, b].sort().join('|'); und[key] = (und[key] || 0) + c; }
        const edges = Object.entries(und).sort((x, y) => y[1] - x[1]);
        const maxE = edges[0]?.[1] || 1, maxR = Math.max(1, ...Object.values(received));
        const strongest = new Set();
        for (const s of nodesSet) edges.filter(([k]) => k.split('|').includes(s)).slice(0, 3).forEach(([k]) => strongest.add(k));
        const keep = edges.filter(([k]) => strongest.has(k) || k.split('|').some(s => sel.has(s)));
        const muted = css('--muted');
        const nodes = [...nodesSet].map(s => ({
          id: s, name: name(s), value: received[s] || 0,
          symbolSize: 14 + 38 * Math.sqrt((received[s] || 0) / maxR),
          itemStyle: { color: sel.size ? (sel.has(s) ? color(s) : muted) : css('--s1'), borderColor: css('--surface'), borderWidth: 2,
            opacity: ps.includes(s) ? 1 : 0.5 },
          label: { show: true, position: 'right', distance: 6, color: css('--ink-2'), fontSize: 12,
            textBorderColor: css('--surface'), textBorderWidth: 3 },
        }));
        const links = keep.map(([k, c]) => {
          const [a, b] = k.split('|'), hot = !sel.size || sel.has(a) || sel.has(b);
          return { source: a, target: b, value: c,
            lineStyle: { width: 0.5 + 7 * c / maxE, color: hot ? css('--seq-2') : css('--grid'), opacity: hot ? 0.55 : 0.35, curveness: 0.12 } };
        });
        return {
          height: narrow() ? 420 : 560,
          option: {
            ...base(),
            tooltip: { ...base().tooltip, formatter: p => p.dataType === 'edge'
              ? tip(full(p.data.value), `mentions between ${name(p.data.source)} and ${name(p.data.target)}`,
                `<br>${esc(name(p.data.source))} → ${esc(name(p.data.target))}: ${full(pair[p.data.source + '>' + p.data.target] || 0)}` +
                `<br>${esc(name(p.data.target))} → ${esc(name(p.data.source))}: ${full(pair[p.data.target + '>' + p.data.source] || 0)}`)
              : tip(full(p.data.value), `times ${p.data.name} is named by others`) },
            series: [{
              type: 'graph', layout: 'force', roam: false, draggable: !narrow(), data: nodes, links,
              force: { repulsion: 450, edgeLength: [60, 180], gravity: 0.15, friction: 0.2 },
              emphasis: { focus: 'adjacency', lineStyle: { opacity: 0.9 } }, labelLayout: { hideOverlap: true },
            }],
          },
          onClick: p => { if (p.dataType === 'node' && ps.includes(p.data.id)) toggle(p.data.id); },
          table: { cols: [{ k: 'a', label: 'Hermit' }, { k: 'b', label: 'Hermit' }, { k: 'ab', label: 'A names B', n: true }, { k: 'ba', label: 'B names A', n: true }, { k: 't', label: 'Total', n: true }],
            rows: edges.map(([k, c]) => { const [a, b] = k.split('|'); return { a: name(a), b: name(b), ab: pair[a + '>' + b] || 0, ba: pair[b + '>' + a] || 0, t: c }; }) },
        };
      } });

    const mode = document.createElement('select');
    mode.setAttribute('aria-label', 'Scale');
    mode.innerHTML = `<option value="rate"${state.heat === 'rate' ? ' selected' : ''}>per hour</option><option value="raw"${state.heat === 'raw' ? ' selected' : ''}>total</option>`;
    mode.onchange = () => { state.heat = mode.value; update(); };
    card(el, { title: 'Mention matrix', wide: true, tools: [mode],
      sub: narrow() ? `Who each Hermit names most in their episodes · ${state.heat === 'rate' ? 'mentions per hour of their footage' : 'total mentions'}`
        : state.heat === 'rate' ? 'Row = who’s talking, column = who gets named · mentions per hour of the row Hermit’s footage'
        : 'Row = who’s talking, column = who gets named · total mentions',
      height: Math.max(260, scope().length * 26 + 110),
      build: () => {
        const rowsH = scope().filter(s => g[s]), cols = ps;
        const tableSpec = { cols: [{ k: 'a', label: 'Named by' }, ...cols.map(b => ({ k: b, label: name(b), n: true }))],
          rows: rowsH.map(a => Object.fromEntries([['a', name(a)], ...cols.map(b => [b, a === b ? null : pair[a + '>' + b] || 0])])) };
        if (narrow()) {      // too many columns for a phone: each Hermit's three most-named instead
          const val = (a, b) => state.heat === 'rate' ? (hrs[a] ? (pair[a + '>' + b] || 0) / hrs[a] : 0) : pair[a + '>' + b] || 0;
          const show = v => state.heat === 'rate' ? v.toFixed(1) + '/h' : full(v);
          const face = s => H[s]?.avatar ? `<img src="${esc(H[s].avatar)}" alt="" loading="lazy">` : '<span class="dot"></span>';
          const html = rowsH.map(a => {
            const top = cols.filter(b => b !== a && val(a, b) > 0).sort((x, y) => val(a, y) - val(a, x)).slice(0, 3);
            return `<li>${face(a)}<b>${esc(name(a))}</b><span class="to">${top.length ? top.map(b => `${esc(name(b))} <span class="muted">${esc(show(val(a, b)))}</span>`).join(' · ') : '<span class="muted">Nobody</span>'}</span></li>`;
          }).join('');
          return { html: `<ul class="names">${html}</ul>`, table: tableSpec };
        }
        const data = [];
        let max = 0;
        rowsH.forEach((a, y) => cols.forEach((b, x) => {
          if (a === b) return;
          const c = pair[a + '>' + b] || 0, v = state.heat === 'rate' ? (hrs[a] ? c / hrs[a] : 0) : c;
          max = Math.max(max, v);
          data.push([x, y, +v.toFixed(2), c]);
        }));
        return {
          option: {
            ...base(),
            grid: { left: 8, right: 16, top: 8, bottom: 56, containLabel: true },
            tooltip: { ...base().tooltip, formatter: p => tip(state.heat === 'rate' ? p.data[2].toFixed(2) + ' / hour' : full(p.data[2]),
              `${name(cols[p.data[0]])} named by ${name(rowsH[p.data[1]])}`, state.heat === 'rate' ? `<br>${full(p.data[3])} times in total` : '') },
            xAxis: axis({ type: 'category', data: cols.map(name), splitArea: { show: false }, axisLabel: { color: css('--ink-2'), rotate: 45, interval: 0 }, axisLine: { show: false } }),
            yAxis: axis({ type: 'category', data: rowsH.map(name), inverse: true, axisLabel: { color: css('--ink-2') }, axisLine: { show: false } }),
            visualMap: { dimension: 2, min: 0, max: max || 1, calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemWidth: 10, itemHeight: 140,
              text: ['more', 'fewer'], textStyle: { color: css('--muted') },
              inRange: { color: [css('--seq-0'), css('--seq-1'), css('--seq-2'), css('--seq-3'), css('--seq-4')] } },
            series: [{ type: 'heatmap', data, itemStyle: { borderColor: css('--surface'), borderWidth: 2, borderRadius: 3 }, emphasis: { itemStyle: { borderColor: css('--ink') } } }],
          },
          table: tableSpec,
        };
      } });

    const teams = seasonTeams();
    if (teams.length) {
      card(el, { title: 'Team talk', wide: true,
        sub: 'Row = whose episodes, column = which team gets named · mentions per hour of the row team’s footage. Hermits on two teams count for both; nobody counts their own name.',
        height: teams.length * 40 + 110,
        build: () => {
          const data = [];
          let max = 0;
          const raw = teams.map(([, a]) => teams.map(([, b]) => sum(a, x => sum(b, y => x === y ? 0 : pair[x + '>' + y] || 0))));
          const th = teams.map(([, a]) => sum(a, x => hrs[x] || 0));
          teams.forEach((_, y) => teams.forEach((_, x) => {
            const v = th[y] ? raw[y][x] / th[y] : 0;
            max = Math.max(max, v);
            data.push([x, y, +v.toFixed(2), raw[y][x]]);
          }));
          const tn = teams.map(([t]) => t);
          return {
            option: {
              ...base(),
              grid: { left: 8, right: 16, top: 8, bottom: narrow() ? 64 : 48, containLabel: true },
              tooltip: { ...base().tooltip, formatter: p => tip(p.value[2].toFixed(2) + ' / hour', `${tn[p.value[0]]} named in ${tn[p.value[1]]}’s episodes`, `<br>${full(p.value[3])} times in total`) },
              xAxis: axis({ type: 'category', data: tn, axisLabel: { color: css('--ink-2'), interval: 0, rotate: narrow() ? 35 : 0 }, axisLine: { show: false } }),
              yAxis: axis({ type: 'category', data: tn, inverse: true, axisLabel: { color: css('--ink-2') }, axisLine: { show: false } }),
              visualMap: { dimension: 2, min: 0, max: max || 1, calculable: false, orient: 'horizontal', left: 'center', bottom: 0, itemWidth: 10, itemHeight: 140,
                text: ['more', 'fewer'], textStyle: { color: css('--muted') },
                inRange: { color: [css('--seq-0'), css('--seq-1'), css('--seq-2'), css('--seq-3'), css('--seq-4')] } },
              series: [{ type: 'heatmap', data: data.map(d => ({ value: d, label: { color: inkOn(cellColor(d[2] / (max || 1))) } })),
                label: { show: true, fontWeight: 600, formatter: p => p.data.value[2].toFixed(1) },
                itemStyle: { borderColor: css('--surface'), borderWidth: 2, borderRadius: 3 }, emphasis: { itemStyle: { borderColor: css('--ink') } } }],
            },
            onClick: p => selectTeam(teams[p.value[1]][1]),
            table: { cols: [{ k: 'a', label: 'In episodes of' }, ...tn.map((t, i) => ({ k: 'c' + i, label: t, n: true, f: v => v.toFixed(2) }))],
              rows: tn.map((t, y) => Object.fromEntries([['a', t], ...tn.map((_, x) => ['c' + x, th[y] ? raw[y][x] / th[y] : 0])])) },
          };
        } });
    }

    const given = mentionsBy(scope());
    card(el, { title: state.sel.length ? `Who ${state.sel.length === 1 ? name(state.sel[0]) + ' talks' : 'they talk'} about` : 'Who gets talked about most',
      sub: state.sel.length ? 'Times each Hermit is named by the selected Hermits' : 'Times each Hermit is named by someone else',
      build: () => hbar(Object.entries(given).filter(([s]) => H[s]).map(([s, value]) => ({ name: name(s), slug: s, value })), { unit: 'mentions' }) });
    if (state.sel.length) {
      card(el, { title: `Who talks about ${state.sel.length === 1 ? name(state.sel[0]) : 'them'}`,
        sub: 'Times the selected Hermits are named in each other Hermit’s episodes, per hour of that Hermit’s footage',
        build: () => hbar(Object.entries(g).filter(([s]) => !sel.has(s)).map(([s, l]) => {
          const c = sum(state.sel, t => pair[s + '>' + t] || 0);
          return { name: name(s), slug: s, value: hrs[s] ? c / hrs[s] : 0, extra: `<br>${full(c)} times in ${hrs[s].toFixed(0)} hours` };
        }), { unit: 'per hour', decimals: 2 }) });
    }
    card(el, { title: state.sel.length === 1 ? `${name(state.sel[0])}’s top 3 contacts over time` : 'Mentions over time',
      sub: state.sel.length === 1 ? 'Times each is named per week in their episodes' : 'Other Hermits named per week',
      build: () => {
        if (state.sel.length === 1) {
          const top3 = Object.entries(given).filter(([s]) => H[s]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([s]) => s);
          return weekly(list, top3.map((t, i) => ({ name: name(t), color: css(`--s${i + 1}`), data: countByWeek(list, v => v.m[t] || 0) })), { whole: true });
        }
        return weekly(list, perHermitSeries(list, l => countByWeek(l, v => sum(Object.values(v.m), x => x)), 'Mentions'), { whole: true });
      } });
    const split = all.filter(v => v.sp);
    if (split.length) {
      const heard = {};   // "guest>host" -> [seconds the guest talks in the host's episodes, episodes]
      for (const v of split) for (const [k, t] of Object.entries(v.sp))
        if (k !== v.h && H[k] && t >= 20) { const x = heard[k + '>' + v.h] ??= [0, 0]; x[0] += t; x[1]++; }
      card(el, { title: state.sel.length ? `Where ${state.sel.length === 1 ? name(state.sel[0]) + ' is' : 'they are'} heard, and who’s heard with them` : 'Heard in each other’s episodes',
        sub: `Minutes one Hermit talks in another’s episodes, told apart by their voices · ${full(split.length)} of ${full(all.length)} episodes split by voice so far`,
        build: () => hbar(Object.entries(heard).filter(([k]) => !sel.size || k.split('>').some(s => sel.has(s))).map(([k, [t, n]]) => {
          const [a, b] = k.split('>');
          return { name: `${name(a)} in ${name(b)}’s`, slug: a, value: Math.round(t / 60), extra: `<br>in ${n} episode${n === 1 ? '' : 's'}` };
        }), { unit: 'minutes', labelWidth: 200 }) });

      const social = {};   // host -> [seconds other Hermits talk, seconds of all speech, {guest: seconds}]
      for (const v of split) {
        const x = social[v.h] ??= [0, 0, {}];
        for (const [k, t] of Object.entries(v.sp)) {
          x[1] += t;
          if (k !== v.h && H[k]) { x[0] += t; x[2][k] = (x[2][k] || 0) + t; }
        }
      }
      card(el, { title: 'How social their episodes are', sub: 'Share of the talking in each Hermit’s own episodes that’s other Hermits',
        build: () => hbar(scope().filter(s => social[s]?.[1]).map(s => {
          const [o, t, by] = social[s], top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3);
          return { name: name(s), slug: s, value: 100 * o / t,
            extra: top.length ? '<br>Heard most: ' + top.map(([k, x]) => `${esc(name(k))} ${Math.round(x / 60)} min`).join(', ') : '' };
        }), { unit: '%', decimals: 0, avg: true }) });

      const talk = {}, sw = {};   // "a+b" -> [a's words, b's words, episodes] talking to each other; "a+b" -> [switches, episodes]
      for (const v of split) {
        for (const [k, [a, b]] of Object.entries(v.cv || {})) { const x = talk[k] ??= [0, 0, 0]; x[0] += a; x[1] += b; x[2]++; }
        for (const [k, n] of Object.entries(v.sw || {})) { const x = sw[k] ??= [0, 0]; x[0] += n; x[1]++; }
      }
      const mine = k => !sel.size || k.split('+').some(s => sel.has(s));
      const duo = (a, b) => `${name(a)} & ${name(b)}`;
      card(el, { title: 'Who carries the conversation', wide: true,
        sub: 'Each one’s share of the words when two Hermits are talking to each other (within half a minute of one answering the other) · the pairs who talk together most',
        build: () => {
          const rows = Object.entries(talk).filter(([k]) => mine(k) && k.split('+').every(s => H[s])).sort((x, y) => y[1][0] + y[1][1] - x[1][0] - x[1][1]).slice(0, 15)
            .map(([k, [ta, tb, n]]) => {
              let [a, b] = k.split('+');
              if (sel.size ? sel.has(b) && !sel.has(a) : tb > ta) { [a, b] = [b, a]; [ta, tb] = [tb, ta]; }
              return { a, b, pa: 100 * ta / (ta + tb), words: ta + tb, n };
            });
          if (!rows.length) return null;
          const fill = [css('--s1'), css('--s2')];
          const series = [0, 1].map(i => ({
            type: 'bar', stack: 'share', barMaxWidth: 18,
            data: rows.map(r => ({ value: +(i ? 100 - r.pa : r.pa).toFixed(1), who: i ? r.b : r.a, r })),
            itemStyle: { color: fill[i], borderRadius: i ? [0, 4, 4, 0] : [4, 0, 0, 4] },
            label: { show: true, color: '#fff', fontSize: 11, fontWeight: 600,
              formatter: p => p.value >= 18 ? `${name(p.data.who)} ${Math.round(p.value)}%` : `${Math.round(p.value)}%` },
          }));
          return {
            height: rows.length * 30 + 40,
            option: {
              ...base(),
              grid: { ...base().grid, left: 16, top: 8, right: 16 },
              tooltip: { ...base().tooltip, trigger: 'item', formatter: p => tip(`${Math.round(p.value)}%`, `${name(p.data.who)}’s share`,
                `<br>${full(p.data.r.words)} words between them, in ${p.data.r.n} episode${p.data.r.n === 1 ? '' : 's'}`) },
              xAxis: axis({ type: 'value', max: 100, axisLabel: { show: false }, splitLine: { show: false } }),
              yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => duo(r.a, r.b)), axisLine: { show: false },
                axisLabel: { color: css('--ink-2'), width: 200, overflow: 'truncate', ellipsis: '…' } }),
              series,
            },
            onClick: p => toggle(p.data.who),
            table: { cols: [{ k: 'pair', label: 'Pair' }, { k: 'sa', label: 'First', n: true, f: v => v.toFixed(0) + '%' },
              { k: 'sb', label: 'Second', n: true, f: v => v.toFixed(0) + '%' }, { k: 'words', label: 'Words', n: true, f: full }],
              rows: rows.map(r => ({ pair: duo(r.a, r.b), sa: r.pa, sb: 100 - r.pa, words: r.words })) },
          };
        } });
      card(el, { title: 'Best double acts', sub: 'Times the talking passes back and forth between two Hermits: one answering the other within a few seconds',
        build: () => hbar(Object.entries(sw).filter(([k]) => mine(k) && k.split('+').every(s => H[s])).map(([k, [n, e]]) => {
          const [a, b] = k.split('+');
          return { name: duo(a, b), slug: sel.has(b) ? b : a, value: n, extra: `<br>in ${e} episode${e === 1 ? '' : 's'}` };
        }), { unit: 'back-and-forths', labelWidth: 200 }) });

      const guest = {};   // Hermit -> [seconds talking in other Hermits' episodes, {host: true}]
      for (const v of split) for (const [k, t] of Object.entries(v.sp))
        if (k !== v.h && H[k] && t >= 20) { const x = guest[k] ??= [0, new Set()]; x[0] += t; x[1].add(v.h); }
      card(el, { title: 'Best guests', sub: 'Minutes each Hermit talks in other Hermits’ episodes',
        build: () => hbar(scope().filter(s => guest[s]).map(s => ({ name: name(s), slug: s, value: Math.round(guest[s][0] / 60),
          extra: `<br>in ${guest[s][1].size} Hermit${guest[s][1].size === 1 ? '’s' : 's’'} episodes` })), { unit: 'minutes' }) });

      if (state.sel.length === 1) {
        const me = state.sel[0], tw = talksWith(me, split);
        const pals = Object.keys(tw).filter(s => H[s] && tw[s].sw).sort((a, b) => tw[b].sw - tw[a].sw);
        card(el, { title: `Who ${name(me)} talks with`, sub: `Back-and-forths with each Hermit, in anyone’s episodes · hover for ${name(me)}’s share of the talking`,
          build: () => hbar(pals.map(s => ({ name: name(s), slug: s, value: tw[s].sw,
            extra: `<br>${name(me)} says ${Math.round(100 * tw[s].mine / ((tw[s].mine + tw[s].theirs) || 1))}% of the words between them` })),
          { unit: 'back-and-forths' }) });
        card(el, { title: `Who ${name(me)} talks with, week by week`, sub: 'Back-and-forths per week with their three most frequent partners',
          build: () => weekly(split, pals.slice(0, 3).map((s, i) => {
            const k = [me, s].sort().join('+');
            return { name: name(s), color: css(`--s${i + 1}`), data: countByWeek(split, v => v.sw?.[k] || 0) };
          })) });
      }

      const was = (then || []).filter(v => v.sp);
      if (was.length) {
        const shareOf = l => { const o = {}; for (const v of l) { const x = o[v.h] ??= [0, 0];
          for (const [k, t] of Object.entries(v.sp)) { x[1] += t; if (k !== v.h && H[k]) x[0] += t; } } return o; };
        const now = shareOf(split), prev = shareOf(was);
        card(el, { title: `How social, ${state.coll} vs ${before.name}`, wide: true,
          sub: `Share of the talking in each Hermit’s own episodes that’s other Hermits · ${full(was.length)} ${before.name} episodes split by voice`,
          build: () => {
            const hs = scope().filter(s => now[s]?.[1] && prev[s]?.[1]).sort((a, b) => now[b][0] / now[b][1] - now[a][0] / now[a][1]);
            if (!hs.length) return null;
            const pct = (o, s) => +(100 * o[s][0] / o[s][1]).toFixed(1);
            return {
              height: hs.length * 34 + 60,
              option: {
                ...base(),
                legend: { top: 0, textStyle: { color: css('--ink-2') } },
                grid: { ...base().grid, left: 16, top: 32, right: 24 },
                tooltip: { ...base().tooltip, trigger: 'axis', axisPointer: { type: 'shadow' },
                  formatter: ps => tip(ps[0].name, '', ps.map(p => `<br>${esc(p.seriesName)}: ${p.value}%`).join('')) },
                xAxis: axis({ type: 'value', axisLabel: { color: css('--muted'), formatter: '{value}%' }, splitLine: { lineStyle: { color: css('--grid') } } }),
                yAxis: axis({ type: 'category', inverse: true, data: hs.map(name), axisLine: { show: false }, axisLabel: { color: css('--ink-2') } }),
                series: [[state.coll, now, '--s1'], [before.name, prev, '--s2']].map(([n, o, c]) => ({ name: n, type: 'bar', barMaxWidth: 10,
                  data: hs.map(s => pct(o, s)), itemStyle: { color: css(c), borderRadius: [0, 3, 3, 0] } })),
              },
              onClick: p => toggle(hs[p.dataIndex]),
              table: { cols: [{ k: 'n', label: 'Hermit' }, { k: 'a', label: state.coll, n: true, f: v => v.toFixed(0) + '%' }, { k: 'b', label: before.name, n: true, f: v => v.toFixed(0) + '%' }],
                rows: hs.map(s => ({ n: name(s), a: pct(now, s), b: pct(prev, s) })) },
            };
          } });
        const swOf = l => { const o = {}; for (const v of l) for (const [k, n] of Object.entries(v.sw || {})) o[k] = (o[k] || 0) + n; return o; };
        const swNow = swOf(split), swPrev = swOf(was);
        // Per 100 episodes split by voice, so a longer season doesn't win on length.
        const per = (n, l) => 100 * n / l.length;
        card(el, { title: 'New double acts', sub: `Pairs talking far more this season than in ${before.name} · back-and-forths per 100 episodes`,
          build: () => hbar(Object.entries(swNow).filter(([k]) => mine(k) && k.split('+').every(s => H[s])).map(([k, n]) => {
            const [a, b] = k.split('+'), p = swPrev[k] || 0;
            return { name: duo(a, b), slug: sel.has(b) ? b : a, value: per(n, split) - per(p, was),
              extra: `<br>${per(n, split).toFixed(0)} per 100 episodes this season, ${per(p, was).toFixed(0)} in ${before.name}` };
          }), { unit: 'more per 100 episodes', decimals: 0, labelWidth: 200 }) });
      }
    }
    card(el, { title: 'Named in episode titles', sub: 'Episodes whose title names another Hermit — usually a collab or a prank',
      build: () => {
        const c = {};
        for (const v of list) for (const s of v.tm) c[s] = (c[s] || 0) + 1;
        return hbar(Object.entries(c).filter(([s]) => H[s]).map(([s, value]) => ({ name: name(s), slug: s, value })), { unit: 'episodes' });
      } });
  },

  async speech(token) {
    const el = reset('speech-cards', token);
    if (!el) return;
    const m = hermitMetrics(), list = vids();
    card(el, { title: 'Speaking pace', sub: VIDEOS.some(v => v.os != null)
      ? 'Words per minute of their own episodes, leaving out the time other Hermits are talking (silence and music count, so it’s lower than conversation pace)'
      : 'Words per minute of footage (silence and music count, so it’s lower than conversation pace)',
      build: () => hbar(pick(m, 'wpm'), { unit: 'words / min', decimals: 0, zoom: true, avg: true }) });
    card(el, { title: 'Vocabulary richness', sub: 'Different words per 100, averaged over every 500-word stretch (fair across episode lengths)',
      build: () => hbar(pick(m, 'richness'), { unit: 'per 100 words', decimals: 1, zoom: true, avg: true }) });
    card(el, { title: 'Filler words', sub: 'Um, uh, like, you know, I mean, basically… per 1,000 words',
      build: () => hbar(pick(m, 'fillers'), { unit: 'per 1,000 words', decimals: 1, avg: true }) });
    card(el, { title: 'Which fillers', sub: 'Most-used filler words in the selected episodes',
      build: () => hbar(Object.entries(lexTotals(list, 'Fillers')).map(([name, value]) => ({ name, value })), { unit: 'times', onSlug: false }) });
    card(el, { title: 'Exclamations', sub: 'Oh no, wow, let’s go… per 1,000 words',
      build: () => hbar(scope().filter(s => m[s]).map(s => {
        const l = list.filter(v => v.h === s), n = sum(Object.values(lexTotals(l, 'Exclamations')), x => x);
        return { name: name(s), slug: s, value: m[s].ownWords ? 1000 * n / m[s].ownWords : 0 };
      }), { unit: 'per 1,000 words', decimals: 1, avg: true }) });
    card(el, { title: 'Laughter', sub: 'Times the captions mark [Laughter], per hour of footage',
      build: () => hbar(pick(m, 'laughs'), { unit: 'per hour', decimals: 1, avg: true }) });

    if (comparing()) {
      card(el, { title: 'Profile', sub: 'Each axis scaled to the highest Hermit this season', height: 400,
        build: () => {
          const keys = [['wpm', 'Pace'], ['richness', 'Vocabulary'], ['fillers', 'Fillers'], ['given', 'Names others'], ['received', 'Gets named'], ['length', 'Episode length']];
          const max = Object.fromEntries(keys.map(([k]) => [k, Math.max(...Object.values(m).map(x => x[k] || 0)) || 1]));
          return {
            option: {
              ...base(), legend: legend(),
              tooltip: { ...base().tooltip, trigger: 'item' },
              radar: { indicator: keys.map(([k, l]) => ({ name: l, max: 1 })), radius: '62%', center: ['50%', '56%'],
                axisName: { color: css('--ink-2') }, splitLine: { lineStyle: { color: css('--grid') } }, splitArea: { show: false }, axisLine: { lineStyle: { color: css('--grid') } } },
              series: [{ type: 'radar', symbolSize: 8, data: state.sel.filter(s => m[s]).map(s => ({
                name: name(s), value: keys.map(([k]) => +((m[s][k] || 0) / max[k]).toFixed(3)),
                lineStyle: { width: 2, color: color(s) }, itemStyle: { color: color(s) }, areaStyle: { color: color(s), opacity: 0.08 } })),
                tooltip: { formatter: p => `<div class="hovercard"><b>${esc(p.name)}</b>` + keys.map(([k, l]) => `<br>${esc(l)}: ${esc(full(m[state.sel.find(s => name(s) === p.name)][k]))}`).join('') + '</div>' } }],
            },
            table: { cols: [{ k: 'name', label: 'Hermit' }, ...keys.map(([k, l]) => ({ k, label: l, n: true }))], rows: state.sel.filter(s => m[s]).map(s => m[s]) },
          };
        } });
    }

    card(el, { title: 'How they open and close an episode', wide: true, sub: 'The most common first and last few words of each Hermit’s episodes',
      build: () => {
        const rows = scope().filter(s => m[s]).map(s => {
          const l = list.filter(v => v.h === s);
          const top = key => {
            const c = {};
            for (const v of l) { const p = v[key].split(' '); const g = (key === 'open' ? p.slice(0, 5) : p.slice(-5)).join(' '); if (g) c[g] = (c[g] || 0) + 1; }
            const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
            return best ? [best[0], best[1]] : ['', 0];
          };
          const [o, on] = top('open'), [c, cn] = top('close');
          return { hermit: name(s), open: `“${o}…”`, on, close: `“…${c}”`, cn, n: l.length };
        });
        return { tableOnly: true, table: { cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'open', label: 'Usual opening' }, { k: 'on', label: 'Episodes', n: true },
          { k: 'close', label: 'Usual sign-off' }, { k: 'cn', label: 'Episodes', n: true }], rows } };
      } });
  },

  async videos(token) {
    const el = reset('videos-cards', token);
    if (!el) return;
    const list = vids();
    const groups = comparing() ? state.sel.map(s => [s, list.filter(v => v.h === s)]) : [[null, list]];
    const scatter = (xf, xType, xName, yf, yName, yType = 'value') => ({
      option: {
        ...base(), legend: groups.length > 1 ? legend() : undefined,
        grid: { ...base().grid, top: groups.length > 1 ? 32 : 16 },
        tooltip: { ...base().tooltip, trigger: 'item', formatter: p => { const v = p.data.v; return tip(full(yf(v)) + ' ' + yName, `· ${H[v.h].short}`, `<br>${esc(v.t)}<br><span class="muted">${esc(v.d)} · ${Math.round(v.dur / 60)} min</span>`); } },
        xAxis: axis({ type: xType, name: xName, nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: css('--muted') }, splitLine: { show: xType !== 'time', lineStyle: { color: css('--grid') } } }),
        yAxis: axis({ type: yType, name: yName, nameTextStyle: { color: css('--muted'), align: 'left' }, axisLabel: { color: css('--muted'), formatter: v => fmt(v) } }),
        series: groups.map(([s, l]) => ({
          type: 'scatter', name: s ? name(s) : 'Episodes', symbolSize: 6,
          itemStyle: { color: s ? color(s) : css('--s1'), opacity: groups.length > 1 ? 0.65 : 0.45 },
          emphasis: { itemStyle: { opacity: 1, borderColor: css('--ink'), borderWidth: 1 } },
          data: l.filter(v => yf(v) != null && xf(v) != null && (yType !== 'log' || yf(v) > 0)).map(v => ({ value: [xf(v), yf(v)], v })),
        })),
      },
      onClick: p => openEpisode(p.data.v.id),
    });
    card(el, { title: 'Views by upload date', sub: 'Each dot is an episode · click one for its page · log scale · recent episodes are still collecting views', build: () => list.length ? scatter(v => v.d, 'time', '', v => v.v, 'views', 'log') : null });
    card(el, { title: 'Views by episode length', sub: 'Do longer episodes get more views? · log scale', build: () => list.length ? scatter(v => Math.round(v.dur / 60), 'value', 'minutes', v => v.v, 'views', 'log') : null });
    card(el, { title: 'Episode length by episode number', sub: 'Minutes, as the season goes on', build: () => list.length ? scatter(v => v.ep, 'value', 'episode', v => Math.round(v.dur / 60), 'minutes') : null });
    card(el, { title: 'Likes per 1,000 views', sub: 'How much viewers liked each episode, relative to its reach',
      build: () => list.length ? scatter(v => v.d, 'time', '', v => v.v && v.l != null ? +(1000 * v.l / v.v).toFixed(1) : null, 'likes / 1k views') : null });
    card(el, { title: 'Every episode', wide: true, sub: 'Click a column to sort; a title opens that episode’s stats',
      build: () => ({ tableOnly: true, table: {
        cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'd', label: 'Date', nowrap: true, f: v => v ? longDate(v) : '' }, { k: 't', label: 'Title', link: r => epHref(r.id), internal: true },
          { k: 'watch', label: '', link: r => ytUrl(r.id), f: () => 'Watch' },
          { k: 'min', label: 'Minutes', n: true }, { k: 'v', label: 'Views', n: true }, { k: 'l', label: 'Likes', n: true }, { k: 'cm', label: 'Comments', n: true },
          { k: 'w', label: 'Words', n: true }, { k: 'wpm', label: 'Words/min', n: true }, { k: 'mentions', label: 'Mentions of Hermits', n: true }, { k: 'top', label: 'Most named' }],
        rows: [...list].sort((a, b) => (b.d || '').localeCompare(a.d || '')).map(v => {
          const top = Object.entries(v.m).sort((a, b) => b[1] - a[1])[0];
          return { ...v, hermit: H[v.h].short, min: Math.round(v.dur / 60), mentions: sum(Object.values(v.m), x => x), top: top ? `${name(top[0])} (${top[1]})` : '' };
        }) } }) });
  },

  async search(token) {
    const input = $('#search-input'), where = $('#search-where');
    input.value = state.search;
    where.hidden = !VIDEOS.some(v => v.sp);      // "as a guest" needs episodes split by voice
    where.value = state.guest && !where.hidden ? 'guest' : '';
    where.onchange = () => { state.guest = where.value === 'guest'; update(); };
    const guest = !where.hidden && state.guest;
    const fixes = season().respell ?? {};   // transcripts have the name corrected, so a search for the old spelling must be too
    const asked = state.search.split(',').map(p => tokenize(p).map(t => t.replace(/^[^']+/, w => fixes[w] ?? w)))
      .filter(p => p.length);
    const phrases = asked.slice(0, MAX_COMPARE);
    $('#search-examples').hidden = !!phrases.length;
    searchBusy(null);
    if (!phrases.length) return catchphraseBoard(token);
    // The selected Hermits' episodes, and others' episodes they're heard in (once those are split by voice).
    const sc = new Set(scope());
    const list = searchList(guest);
    const slugs = [...new Set(list.map(v => v.h))];
    let loaded = 0;
    const progress = () => searchBusy(loaded < slugs.length
      ? `Loading transcripts… ${loaded} of ${slugs.length} ${people()}` : `Searching ${full(list.length)} episodes…`);
    progress();
    let docs;
    try {
      docs = Object.fromEntries(await Promise.all(slugs.map(async s => {
        const d = await transcripts(s);
        loaded++;
        if (token === renderToken) progress();
        return [s, d];
      })));
      await new Promise(r => setTimeout(r, 20));    // let the status paint before the synchronous count
    } catch (e) {
      if (token === renderToken) searchBusy(null);
      throw e;
    }
    const el = reset('search-cards', token);
    if (!el) return;
    searchBusy(null);
    const labels = phrases.map(p => p.join(' '));
    const hits = [];       // {v, start, text, i, who, n}: `who` said it, in v's episode
    const said = phrases.map(() => ({}));     // per phrase: speaker -> times
    for (const v of list) {
      for (const [start, text, who = v.h] of docs[v.h]?.[v.id] || []) {
        if (!sc.has(who) || (guest && who === v.h)) continue;
        const toks = tokenize(text);
        phrases.forEach((p, i) => {
          const n = countPhrase(toks, p);
          if (n) { said[i][who] = (said[i][who] || 0) + n; hits.push({ v, start, text, i, who, n }); }
        });
      }
    }
    const pcolor = i => css(`--s${i + 1}`);
    card(el, { title: 'Times said, by Hermit', sub: (phrases.length > 1 ? labels.map(l => `“${l}”`).join(' · ') : `“${labels[0]}” · per hour of footage in the table`)
        + (asked.length > phrases.length ? ` · only the first ${MAX_COMPARE} are searched` : ''),
      build: () => {
        const g = byHermit(VIDEOS);
        const rows = [...sc].map(s => {
          const r = { name: name(s), slug: s, hours: hours(sum(g[s] || [], v => v.dur)) };
          phrases.forEach((_, i) => { r['p' + i] = said[i][s] || 0; r['r' + i] = r.hours ? r['p' + i] / r.hours : 0; });
          return r;
        }).filter(r => phrases.some((_, i) => r['p' + i])).sort((a, b) => b.p0 - a.p0 || (b.p1 || 0) - (a.p1 || 0));
        if (!rows.length) return { empty: 'Not said in the selected episodes.' };
        return {
          height: Math.max(160, rows.length * (phrases.length > 1 ? 34 : 24) + 40),
          option: {
            ...base(), legend: phrases.length > 1 ? legend() : undefined,
            grid: { ...base().grid, top: phrases.length > 1 ? 32 : 16 },
            tooltip: { ...base().tooltip, trigger: 'axis', axisPointer: { type: 'shadow' },
              formatter: ps => `<div class="hovercard">${esc(ps[0].name)}` + ps.map(p => `<br><b>${full(p.value)}</b> “${esc(p.seriesName)}”`).join('') + '</div>' },
            xAxis: axis({ type: 'value', axisLabel: { show: false }, splitLine: { show: false } }),
            yAxis: axis({ type: 'category', inverse: true, data: rows.map(r => r.name), axisLine: { show: false }, axisLabel: { color: css('--ink-2') } }),
            series: phrases.map((_, i) => ({ type: 'bar', name: labels[i], barMaxWidth: 12, barGap: '20%',
              itemStyle: { color: phrases.length > 1 ? pcolor(i) : css('--s1'), borderRadius: [0, 4, 4, 0] },
              label: { show: true, position: 'right', color: css('--ink-2'), fontSize: 12 },
              data: rows.map(r => r['p' + i]) })),
          },
          onClick: p => toggle(rows[p.dataIndex].slug),
          table: { cols: [{ k: 'name', label: 'Hermit' }, ...phrases.flatMap((_, i) => [{ k: 'p' + i, label: `“${labels[i]}”`, n: true }, { k: 'r' + i, label: 'per hour', n: true, f: v => v.toFixed(2) }])], rows },
        };
      } });
    card(el, { title: 'Over the season', sub: 'Times said per week',
      build: () => weekly(list, phrases.map((_, i) => ({ name: labels[i], color: phrases.length > 1 ? pcolor(i) : css('--s1'), data: countByWeek(hits.filter(h => h.i === i).map(h => ({ d: h.v.d, n: h.n })), x => x.n) })), { type: phrases.length > 1 ? 'line' : 'bar', whole: true }) });
    card(el, { title: 'Every moment', wide: true, sub: `${full(hits.length)} moments${hits.length > 400 ? ' · newest 400 shown' : ''} · click a time to jump straight to it`,
      build: () => {
        if (!hits.length) return { empty: 'Not said in the selected episodes.' };
        hits.sort((a, b) => (b.v.d || '').localeCompare(a.v.d || '') || a.start - b.start);
        const ul = document.createElement('ul');
        ul.className = 'kwic';
        for (const h of hits.slice(0, 400)) {
          const li = document.createElement('li');
          const meta = document.createElement('div');
          meta.className = 'meta';
          const a = document.createElement('a');
          a.href = ytUrl(h.v.id, h.start);
          a.target = '_blank'; a.rel = 'noopener';
          a.textContent = clock(h.start);
          const ep = document.createElement('a');
          ep.href = epHref(h.v.id); ep.textContent = h.v.t; ep.className = 'ep-link';
          meta.append(`${H[h.who].short}${h.who !== h.v.h ? ` in ${H[h.v.h].short}’s episode` : ''} · ${h.v.d} · `, a, ' · ', ep);
          const p = document.createElement('div');
          p.innerHTML = highlight(excerpt(h.text, phrases[h.i]), phrases[h.i]);
          li.append(meta, p);
          ul.appendChild(li);
        }
        return { node: pageList(ul, 50) };
      } });
  },

  status: statusPage,
};

const byNewest = (a, b) => (b.d || '').localeCompare(a.d || '') || (b.ts || 0) - (a.ts || 0);

/** Episodes since this browser's last visit (or, with none, the season's last week of uploads), pairs of
    Hermits talking about each other for the first time in that stretch, and the words of the week. */
function whatsNew() {
  const list = vids(), wk = META.week?.[state.coll];
  const fresh = VISIT.prev ? list.filter(v => added(v) > VISIT.prev) : [];
  let title, sub, eps, from;
  if (fresh.length) {
    eps = fresh; from = new Date(VISIT.prev * 1000).toISOString().slice(0, 10);
    title = 'New since your last visit';
    sub = `${fresh.length} episode${fresh.length === 1 ? '' : 's'} added since ${longDate(VISIT.prev)}`;
  } else if (wk) {
    eps = list.filter(v => v.d && v.d >= wk.from); from = wk.from;
    title = Date.now() - Date.parse(wk.to + 'T00:00:00Z') < 8 * 86400e3 ? 'This week' : 'The last week of uploads';
    sub = `${longDate(wk.from)} – ${longDate(wk.to)}` + (VISIT.prev ? ' · nothing new since your last visit' : '');
  } else return null;
  eps = [...eps].sort(byNewest);

  // First episode of the season where one Hermit names another (twice or more: one could be a mishearing).
  const first = {};     // "a>b" -> [episode, times]
  for (const [by, k, c, v] of namings([...VIDEOS].sort((a, b) => byNewest(b, a))))
    if (H[k] && H[by] && c >= 2) first[by + '>' + k] ??= [v, c];
  const sc = new Set(scope());
  const firsts = Object.entries(first).filter(([k, [v]]) => v.d && v.d >= from && k.split('>').some(s => sc.has(s)))
    .sort((a, b) => byNewest(a[1][0], b[1][0])).slice(0, 8);

  const face = s => H[s]?.avatar ? `<img src="${esc(H[s].avatar)}" alt="" loading="lazy">` : '<span class="dot"></span>';
  const epList = eps.length ? `<ul class="news-list">${eps.slice(0, 8).map(v => `<li>${face(v.h)}<div><a href="${esc(epHref(v.id))}">${esc(v.t)}</a>
      <div class="muted small">${esc(name(v.h))} · ${esc(longDate(v.d))}</div></div></li>`).join('')}</ul>
      ${eps.length > 8 ? `<a class="small" href="${esc(hashFor({ tab: 'videos', ep: null }))}">and ${eps.length - 8} more in Videos</a>` : ''}`
    : `<p class="muted small">No episodes from the selected ${people()} in this stretch.</p>`;
  const pairList = firsts.length ? `<ul class="news-list">${firsts.map(([k, [v, c]]) => {
      const [a, b] = k.split('>');
      return `<li>${face(a)}<div>${esc(name(a))} talks about ${esc(name(b))} <span class="muted">(${c} times)</span>
        <div class="muted small"><a href="${esc(epHref(v.id))}">${esc(longDate(v.d))}</a>${a !== v.h ? ` · in ${esc(name(v.h))}’s episode` : ''}</div></div></li>`;
    }).join('')}</ul>` : '<p class="muted small">No new pairs in this stretch.</p>';
  const ww = wk?.words?.length ? `<div class="phrases">${wk.words.map(([w, , c]) => `<a class="w" href="${esc(searchHref(w))}" title="said ${c} times that week">${esc(w)}</a>`).join('')}</div>
      <p class="muted small">Said far more from ${esc(longDate(wk.from))} to ${esc(longDate(wk.to))} than earlier in the season, by all ${people()} · click one to search it</p>`
    : '<p class="muted small">Not enough that week to say.</p>';
  return { title, sub, html: `<div class="news">
    <div><h4>Episodes</h4>${epList}</div>
    <div><h4>Talking about each other for the first time this season</h4>${pairList}</div>
    <div><h4>Words of the week</h4>${ww}</div></div>` };
}

/** The episodes a search covers: the selected Hermits' own, and others' they're heard in (once those are split
    by voice); with `guest`, only the others'. */
function searchList(guest) {
  const sc = new Set(scope());
  return VIDEOS.filter(v => guest ? Object.keys(v.sp || {}).some(s => s !== v.h && sc.has(s))
    : sc.has(v.h) || Object.keys(v.sp || {}).some(s => sc.has(s)));
}

/** Start fetching the transcripts a search will need (megabytes) as soon as someone goes to type one. */
export function prefetchSearch() {
  if (navigator.connection?.saveData) return;
  for (const s of new Set(searchList(state.guest).map(v => v.h))) transcripts(s).catch(() => { /* the search will say */ });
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
    return p && n ? { name: `${name(s)}: “${p[0]}”`, slug: s, phrase: p[0], value: 100 * p[3] / n,
      extra: `<br>in ${p[3]} of ${n} episodes · said ${full(p[2])} times` } : null;
  }).filter(Boolean);
  card(el, { title: 'Catchphrase leaderboard', wide: true,
    sub: 'Each Hermit’s most characteristic phrase and the share of their episodes it’s in · click one to search it',
    build: () => {
      const r = hbar(items, { unit: '% of episodes', decimals: 0, onSlug: false, top: 40, labelWidth: 300 });
      if (!r) return { empty: 'No catchphrases for this selection yet.' };
      const sorted = [...items].sort((a, b) => b.value - a.value);
      r.onClick = p => { location.hash = searchHref(sorted[p.dataIndex].phrase, []); };
      r.table = { cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'phrase', label: 'Catchphrase', link: x => searchHref(x.phrase, []), internal: true },
        { k: 'value', label: '% of episodes', n: true, f: v => v.toFixed(0) }], rows: sorted.map(x => ({ ...x, hermit: name(x.slug) })) };
      return r;
    } });
}

function searchBusy(msg) {
  const status = $('#search-status'), btn = $('#search-form button');
  status.hidden = !msg;
  status.lastElementChild.textContent = msg || '';
  btn.disabled = !!msg;
  btn.textContent = msg ? 'Searching…' : 'Search';
}
