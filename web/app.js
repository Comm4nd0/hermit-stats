/* Hermit Stats: everything is computed at build time per video / per Hermit; this page only sums the current
   selection. This file draws the filters, redraws on every change, and starts the page. */

import { esc } from './text.js';
import { $, full, hours, narrow, sum } from './util.js';
import {
  H, MAX_COMPARE, META, VIDEOS, color, comparing, friend, fullName, hermitcraft, inPage, loadFaces, loadMeta,
  loadSeason, name, pageTitle, people, present, readUrl, readVisit, seasonTeams, state, teamPressed, writeUrl,
} from './store.js';
import { charts, refit } from './charts.js';
import { closeShare, openShare, showShared, tileOpts } from './share.js';
import { TABS } from './tabs.js';
import { episodePage } from './episode.js';
import { drawLand, landEvents, landHint, paintWall } from './blocks.js';

export function toggle(slug) {
  const i = state.sel.indexOf(slug);
  if (i >= 0) state.sel.splice(i, 1); else state.sel.push(slug);
  state.ep = null;
  update();
}

/** Select exactly a team's members (those with videos this season); clicking the selected team clears it. */
export function selectTeam(members) {
  state.sel = teamPressed(members) ? [] : members.filter(s => present().includes(s));
  state.ep = null;
  update();
}

function drawFilters() {
  const sel = $('#collection');
  const series = [...new Set(META.seasons.map(s => s.series))];
  sel.innerHTML = series.map(name => `<optgroup label="${esc(name)}">` + META.seasons.filter(s => s.series === name)
    .map(s => `<option${s.name === state.coll ? ' selected' : ''}>${esc(s.name)}</option>`).join('') + '</optgroup>').join('');
  const box = $('#hermits');
  box.innerHTML = '';
  const all = document.createElement('button');
  all.type = 'button'; all.className = 'chip all'; all.textContent = `All ${people()}`;
  $('#people').textContent = people() === 'players' ? 'Players' : 'Hermits';
  all.setAttribute('aria-pressed', String(!state.sel.length));
  all.onclick = () => { state.sel = []; state.ep = null; update(); };
  box.appendChild(all);
  for (const slug of present()) {
    const h = H[slug];
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.title = fullName(slug) + (friend(slug) ? ' · friend of the Hermits' : '');
    b.setAttribute('aria-pressed', String(state.sel.includes(slug)));
    if (h.avatar) { const img = new Image(); img.src = h.avatar; img.alt = ''; img.loading = 'lazy'; b.appendChild(img); }
    else { const d = document.createElement('span'); d.className = 'dot'; b.appendChild(d); }
    b.appendChild(document.createTextNode(h.short));
    if (comparing() && state.sel.includes(slug)) {
      const k = document.createElement('span'); k.className = 'key'; k.style.background = color(slug); b.appendChild(k);
    }
    b.onclick = () => toggle(slug);
    box.appendChild(b);
  }
  const teams = seasonTeams();
  const tbox = $('#teams');
  tbox.innerHTML = '';
  tbox.hidden = !teams.length;
  for (const [team, members] of teams) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip team';
    b.title = members.map(name).join(', ');
    b.setAttribute('aria-pressed', String(teamPressed(members)));
    const faces = document.createElement('span');
    faces.className = 'faces';
    for (const s of members) {
      if (!H[s]?.avatar) continue;
      const img = new Image(); img.src = H[s].avatar; img.alt = ''; img.loading = 'lazy'; faces.appendChild(img);
    }
    b.append(faces, team);
    b.onclick = () => selectTeam(members);
    tbox.appendChild(b);
  }
  $('#sel-hint').textContent = !state.sel.length ? '— pick up to 3 to compare'
    : state.sel.length > MAX_COMPARE ? `— ${state.sel.length} selected, shown together` : '— click again to deselect';
  const list = VIDEOS;
  $('#summary').textContent = `${state.coll}\u00a0· ${full(list.length)} episodes\u00a0· ${full(Math.round(hours(sum(list, v => v.dur))))} hours\u00a0· ${present().length} ${people()}` + (hermitcraft() ? '' : ` (${present().filter(s => !friend(s)).length} Hermits, ${present().filter(friend).length} friends of the Hermits)`);
  $('#search-hint').textContent = `Counts every time a word or phrase is said in the selected ${people()}' episodes, and lists each moment with a link straight to it.`;
  $('#land-hint').textContent = landHint();
  const panel = state.ep ? 'episode' : state.tab;
  for (const b of document.querySelectorAll('.tabs button')) {
    b.setAttribute('aria-selected', String(b.dataset.tab === panel));
    b.tabIndex = b.dataset.tab === (state.tab === 'status' ? 'overview' : state.tab) ? 0 : -1;     // one tab stop; arrows move along
  }
  for (const p of document.querySelectorAll('[data-panel]')) p.classList.toggle('on', p.dataset.panel === panel);
  document.body.classList.toggle('page-status', panel === 'status');     // the status page isn't per season or Hermit
  drawLand();
  chipRows();
}

/** Where the chips or the tabs are one row that scrolls sideways (the compact bar, and always on a phone), bring
    the selected one into view, and fade the ends that have more past them. */
function chipRows(reveal = true) {
  for (const box of document.querySelectorAll('#bar .chips, #bar .tabs')) {
    const on = box.querySelector('[aria-pressed="true"], [aria-selected="true"]');
    if (reveal && on && box.scrollWidth > box.clientWidth) {
      const l = on.offsetLeft - box.offsetLeft, r = l + on.offsetWidth;
      if (l < box.scrollLeft + 24 || r > box.scrollLeft + box.clientWidth - 24) box.scrollLeft = l - 48;
    }
    box.classList.toggle('more-l', box.scrollLeft > 2);
    box.classList.toggle('more-r', box.scrollLeft + box.clientWidth < box.scrollWidth - 2);
  }
}

export let renderToken = 0;
let lastPanel = null;

export async function update() {
  const panel = state.ep ? 'episode' : state.tab;
  if (panel !== lastPanel && scrollY > $('#bar-anchor').offsetTop) scrollTo({ top: 0 });   // a different page starts at its top
  lastPanel = panel;
  writeUrl();
  document.title = pageTitle();
  drawFilters();
  const token = ++renderToken, main = $('#main');
  // Hold the page's height while the panel is emptied and redrawn, so changing the season or the Hermits
  // keeps you at the same chart instead of the browser clamping the scroll position.
  main.style.minHeight = main.offsetHeight + 'px';
  main.classList.add('loading');
  let failed = false;
  try {
    // The charts put faces on their axes: wait for those, but not long.
    await Promise.race([loadFaces(META.hermits.filter(h => h.present).map(h => h.slug)), new Promise(r => setTimeout(r, 1200))]);
    if (token !== renderToken) return;
    await (state.ep ? episodePage : TABS[state.tab])?.(token);
  } catch (e) {
    console.error(e);
    failed = true;
  }
  if (token !== renderToken) return;
  main.classList.remove('loading');
  main.style.minHeight = '';
  $('#load-error').hidden = !failed;      // otherwise a failed fetch just leaves the old charts, dimmed
  if (!failed) showShared();
}

export function reset(id, token) {
  if (token !== renderToken) return null;      // a newer render has started
  while (charts.length) charts.pop().dispose();
  const el = document.getElementById(id);
  el.innerHTML = '';
  return el;
}

function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  showLight();
}

/** The wall for this light, and what the sun or the moon in the header does. */
function showLight() {
  paintWall();
  const to = document.documentElement.dataset.theme === 'light' ? 'night' : 'day';
  $('#theme .word').textContent = `Make it ${to}`;
  $('#theme').title = `Make it ${to}`;
  $('#theme').setAttribute('aria-label', `Make it ${to}`);
}

/** "Seasons 9, 10 and 11", "Season 11 and Wild Life". */
function seasonList(names) {
  const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });
  const nums = names.map(n => /^Season (\d+)$/.exec(n)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
  const rest = names.filter(n => !/^Season \d+$/.test(n));
  return and.format([...(nums.length > 1 ? [`Seasons ${and.format(nums.map(String))}`] : nums.map(n => `Season ${n}`)), ...rest]);
}

/** Load the season the state now names. If that fails, say so and stay on the one that's showing. */
async function enterSeason(previous) {
  try {
    await loadSeason();
    return true;
  } catch (e) {
    console.error(e);
    state.coll = previous;
    writeUrl();
    drawFilters();
    $('#load-error').hidden = false;
    return false;
  }
}

async function boot() {
  readVisit();
  showLight();
  // The charts are drawn once, in whatever font is there: wait for the page's own, but not long.
  const fonts = Promise.race([Promise.all(['20px "Jersey 10"', '16px Rubik', '500 16px Rubik'].map(f => document.fonts.load(f))), new Promise(r => setTimeout(r, 2000))]).catch(() => {});
  await loadMeta();
  readUrl();
  await loadSeason();
  await fonts;
  landEvents();
  // Which seasons are split by voice comes from the build, not from this page's text.
  if (META.voices) $('#voice-note').textContent = META.voices.length
    ? `so in ${seasonList(META.voices)} each episode is split by voice: other Hermits’ words count as theirs, and voices it can’t place count for nobody. In other seasons, everything said in an episode counts as the channel owner’s.`
    : 'so everything said in an episode counts as the channel owner’s.';
  $('#updated').textContent = `Updated ${new Date(META.generated * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`;

  $('#collection').onchange = async e => {
    const was = state.coll;
    state.coll = e.target.value; state.ep = null;
    if (await enterSeason(was)) update();
  };
  const tabs = [...document.querySelectorAll('.tabs button')];
  for (const b of tabs) b.onclick = () => { state.tab = b.dataset.tab; state.ep = null; update(); };
  $('.tabs').addEventListener('keydown', e => {      // arrow keys move along the tabs, as in any tab list
    const i = tabs.indexOf(document.activeElement), n = tabs.length;
    const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (i < 0 || to == null) return;
    e.preventDefault();
    tabs[to].focus();
    tabs[to].click();
  });
  $('#load-error button').onclick = () => update();
  $('#search-form').onsubmit = e => { e.preventDefault(); state.search = $('#search-input').value.trim(); update(); };
  $('#theme').onclick = () => {
    const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(t);
    try { localStorage.setItem('theme', t); } catch { /* storage blocked */ }
    update();
  };
  // Until a theme is picked here, follow the system's (index.html sets the first one before anything is drawn).
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', e => {
    try { if (localStorage.getItem('theme')) return; } catch { /* storage blocked */ }
    applyTheme(e.matches ? 'light' : 'dark');
    update();
  });
  const route = async () => {      // to wherever the address bar now says
    const was = [state.ep, state.tab, state.coll];
    readUrl();
    if (!await enterSeason(was[2])) return;
    if (state.ep !== was[0] || state.tab !== was[1]) scrollTo({ top: 0 });
    update();
  };
  addEventListener('popstate', route);           // Back and Forward, and a changed #
  addEventListener('click', e => {               // a link to another part of the page doesn't load it again
    const a = e.target.closest?.('a[href]');
    if (!a || a.target || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !inPage(a)) return;
    e.preventDefault();
    history.pushState(null, '', a.href);
    route();
  });
  document.addEventListener('goto', e => { history.pushState(null, '', e.detail); route(); });
  let rt, wasNarrow = narrow();
  addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      chipRows(false);
      drawLand();
      if (narrow() !== wasNarrow) { wasNarrow = narrow(); update(); }     // some cards have a phone layout
      else charts.forEach(refit);
    }, 120);
  });
  for (const box of document.querySelectorAll('#bar .chips, #bar .tabs')) box.addEventListener('scroll', () => chipRows(false), { passive: true });
  // Table headers stick just under the filter bar, whatever its height.
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', $('#bar').offsetHeight + 'px')).observe($('#bar'));
  // Once scrolled into the charts, compact the filters so they and the tabs stay in reach without taking the screen.
  // Different thresholds for folding and unfolding, so the bar's change in height can't make it flicker.
  const bar = $('#bar');
  addEventListener('scroll', () => {
    const y = scrollY, top = $('#bar-anchor').offsetTop;
    const was = bar.classList.contains('compact');
    if (y > top + 160) bar.classList.add('compact'); else if (y < top + 8) bar.classList.remove('compact');
    if (bar.classList.contains('compact') !== was) chipRows();
  }, { passive: true });
  for (const box of [$('#tiles'), $('#episode-tiles')]) box.addEventListener('click', e => {
    const b = e.target.closest('.tile-share');
    if (b) { e.stopPropagation(); openShare(b, tileOpts(b.closest('.tile'))); }
  });
  addEventListener('click', e => { if (!e.target.closest('.share-menu')) closeShare(); });
  addEventListener('keydown', e => { if (e.key === 'Escape') closeShare(); });
  for (const b of document.querySelectorAll('.examples button')) b.onclick = () => { state.search = b.textContent; update(); };
  update();
}

boot().catch(e => { console.error(e); $('#summary').textContent = 'Could not load the stats.'; });
