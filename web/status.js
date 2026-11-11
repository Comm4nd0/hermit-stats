/* The status page: how the nightly job is doing. */

import { esc } from './text.js';
import { $, ago, full, sum, ytUrl } from './util.js';
import { META, name, statusData } from './store.js';
import { card, hbar } from './charts.js';
import { reset } from './app.js';

/** How the nightly job is doing: when the site was built, the last sync, and videos still without a transcript. */
export async function statusPage(token) {
  const st = await statusData();
  const el = reset('status-cards', token);
  if (!el) return;
  const run = st.sync, now = Date.now() / 1000, DAY = 86400;
  const problems = [];
  if (now - st.generated > 1.5 * DAY) problems.push(`the site was last built ${ago(st.generated)}`);
  if (!run) problems.push('no sync run has been recorded yet');
  else {
    if (now - run.finished > 1.5 * DAY) problems.push(`the last sync finished ${ago(run.finished)}`);
    if (run.bot_check) problems.push('YouTube bot-checked the last sync, so it stopped early');
    if (run.failed) problems.push(`${run.failed} video${run.failed === 1 ? '' : 's'} failed in the last sync`);
  }
  $('#status-head').innerHTML = `<a class="back" href="#tab=overview">← Back to the stats</a><div class="health ${problems.length ? 'warn' : 'ok'}" role="status"><b>${problems.length ? 'Needs a look' : 'All good'}</b>
    <span>${problems.length ? esc(problems.join('; ')) + '.' : 'Built and synced in the last day, nothing failed.'}</span></div>`;

  const why = {};
  for (const w of st.waiting) why[w.why] = (why[w.why] || 0) + 1;
  const tiles = [
    ['Site built', ago(st.generated)], ['Last sync finished', run ? ago(run.finished) : '—'],
    ['Last sync took', run ? `${Math.max(1, Math.round((run.finished - run.started) / 60))} min` : '—'],
    ['Transcribed last sync', run?.transcribed != null ? `${full(run.transcribed)} of ${full(run.todo)}` : '—'],
    ['Via Whisper last sync', run ? full(run.whispered) : '—'], ['Waiting for a transcript', full(st.waiting.length)],
    ['Waiting for Whisper', full(why['Waiting for Whisper'] || 0)], ['Episodes in the stats', full(sum(Object.values(st.counts).flatMap(Object.values), c => sum(Object.values(c), n => n)))],
  ];
  $('#status-tiles').innerHTML = tiles.map(([k, v]) => `<div class="tile"><div class="v${/ago|now| of /.test(v) ? ' text' : ''}">${esc(v)}</div><div class="k">${esc(k)}</div></div>`).join('');

  card(el, { title: 'Why videos are waiting', sub: 'Videos found in a season playlist that have no transcript yet',
    build: () => st.waiting.length ? hbar(Object.entries(why).map(([n, value]) => ({ name: n, value })), { unit: 'videos', onSlug: false, labelWidth: 220 })
      : { empty: 'Every video found has a transcript.' } });
  card(el, { title: 'Where transcripts come from', sub: 'Every episode in the stats, by season',
    build: () => {
      const label = { 'auto-captions': 'YouTube auto-captions', 'manual-captions': 'Creator’s captions', whisper: 'Whisper (no captions)' };
      const rows = META.collections.map(c => {
        const r = { name: c };
        for (const k of Object.keys(label)) r[k] = sum(Object.values(st.counts[c] || {}), n => n[k] || 0);
        return r;
      }).filter(r => Object.keys(label).some(k => r[k]));
      return { tableOnly: true, table: { cols: [{ k: 'name', label: 'Season' }, ...Object.entries(label).map(([k, l]) => ({ k, label: l, n: true }))], rows } };
    } });
  if (st.voices && Object.keys(st.voices).length) card(el, { title: 'Split by voice', sub: 'Episodes where who’s talking was worked out from the audio · in the rest (new, failed, or a dubbed audio track), every word counts as the owner’s',
    build: () => ({ tableOnly: true, table: { cols: [{ k: 'name', label: 'Season' }, { k: 'split', label: 'Split', n: true }, { k: 'all', label: 'Episodes', n: true },
      { k: 'pct', label: 'Share', n: true, f: v => v.toFixed(0) + '%' }],
      rows: META.collections.filter(c => st.voices[c]).map(c => ({ name: c, ...st.voices[c], pct: 100 * st.voices[c].split / st.voices[c].all })) } }) });
  card(el, { title: 'Waiting for a transcript', wide: true, sub: 'Newest first · the nightly run retries these; private and removed videos once a week',
    build: () => st.waiting.length ? { tableOnly: true, table: {
      cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'season', label: 'Season' }, { k: 'd', label: 'Uploaded' },
        { k: 't', label: 'Title', link: r => ytUrl(r.id) }, { k: 'why', label: 'Why' }, { k: 'since', label: 'Since' }],
      rows: st.waiting.map(w => ({ ...w, hermit: name(w.h), season: w.c.join(', '), t: w.t || w.id, since: w.at ? ago(w.at) : '' })) } } : null });
  const unlisted = st.unlisted || [];
  card(el, { title: 'Missing from a season playlist', wide: true,
    sub: `${full(unlisted.length)} episode${unlisted.length === 1 ? '' : 's'} found by title that aren’t in the creator’s own season playlist · Hermits: adding them helps anyone watching in order`,
    build: () => unlisted.length ? { tableOnly: true, table: {
      cols: [{ k: 'hermit', label: 'Hermit' }, { k: 'c', label: 'Season' }, { k: 'd', label: 'Uploaded' }, { k: 't', label: 'Title', link: r => ytUrl(r.id) }],
      rows: unlisted.map(u => ({ ...u, hermit: name(u.h), t: u.t || u.id })) } } : { empty: 'Every episode found is in its creator’s season playlist.' } });
  card(el, { title: 'Episodes by Hermit', wide: true, sub: 'Transcribed episodes in the stats and videos still waiting, per season',
    build: () => {
      const rows = [];
      for (const c of META.collections) for (const h of META.hermits) {
        const n = st.counts[c]?.[h.slug] || {}, have = sum(Object.values(n), x => x), wait = st.waiting.filter(w => w.h === h.slug && w.c.includes(c)).length;
        if (have || wait) rows.push({ season: c, hermit: h.short, have, wait, whisper: n.whisper || 0 });
      }
      return { tableOnly: true, table: { cols: [{ k: 'season', label: 'Season' }, { k: 'hermit', label: 'Hermit' }, { k: 'have', label: 'In the stats', n: true },
        { k: 'wait', label: 'Waiting', n: true }, { k: 'whisper', label: 'Via Whisper', n: true }], rows } };
    } });
}
