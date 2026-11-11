/* Sharing a card or a number tile as a picture or a link, and the per-Hermit share cards. */

import { esc, slugify } from './text.js';
import { $, css, fitText, fmt, full } from './util.js';
import {
  H, MAX_COMPARE, META, VIDEOS, color, fullName, hashFor, hermitcraft, name, people, season, seasonTeams, state,
  teamPressed, writeHash,
} from './store.js';
import { hermitMetrics, mentionsBy, namings, talksWith } from './stats.js';

const siteName = () => (META.site || location.origin).replace(/^https?:\/\//, '');

/** What a shared picture is of: the season and who's selected, or the episode. */
function shareContext() {
  if (state.ep) { const v = VIDEOS.find(x => x.id === state.ep); return `${name(v.h)} · ${v.t}`; }
  const s = hermitcraft() ? `Hermitcraft ${state.coll}` : `${season().series}: ${state.coll}`;
  if (!state.sel.length) return `${s} · all ${people()}`;
  const team = seasonTeams().find(([, m]) => teamPressed(m));
  return `${s} · ` + (team ? team[0] : state.sel.length <= MAX_COMPARE ? state.sel.map(name).join(', ') : `${state.sel.length} ${people()}`);
}

const shareFile = id => `hermit-stats-${slugify(state.coll)}-${id}.png`;

export function tileHTML(k, v, extra = '') {
  const id = 'tile-' + slugify(k);
  return `<div class="tile" data-share="${esc(id)}"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div>${extra}
    <button type="button" class="tile-share" aria-label="Share “${esc(k)}”" title="Share">${SHARE_ICON}</button></div>`;
}

const SHARE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.5v9M4.5 5 8 1.5 11.5 5M3 8.5v5h10v-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export function shareButton(opts) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'share-btn'; b.title = 'Share this as a picture or a link';
  b.innerHTML = `${SHARE_ICON} Share`;
  b.onclick = e => { e.stopPropagation(); openShare(b, opts()); };
  return b;
}

let h2i;

const loadH2I = () => h2i ??= new Promise((res, rej) => {
  const sc = document.createElement('script');
  sc.src = 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js';
  sc.integrity = 'sha384-UbfRVKN3/elS1r7JcK2FhmPP+KlJ4CvYwbyYD7tH+uTkbT9bNJr9eJeQ0FoFbAgz';
  sc.crossOrigin = 'anonymous';
  sc.onload = () => res(window.htmlToImage); sc.onerror = () => { h2i = null; rej(new Error('could not load html-to-image')); };
  document.head.appendChild(sc);
});

/** A card as a picture: the card itself, with what it's of above and the site's name below. */
export function shareOpts(el) {
  const id = el.dataset.share;
  return { id, file: shareFile(id), title: $('h3', el).textContent, image: async () => {
    const lib = await loadH2I();
    const top = document.createElement('p'), foot = document.createElement('p');
    top.className = 'cap-ctx'; top.textContent = shareContext();
    foot.className = 'cap-foot'; foot.innerHTML = `<b>${esc(siteName())}</b><span>Unofficial fan project · from every episode’s captions</span>`;
    // At most 900px wide, so the text in the picture stays readable on a wide screen.
    const resize = () => el.querySelectorAll('.chart').forEach(d => echarts.getInstanceByDom(d)?.resize({ animation: { duration: 0 } }));
    el.prepend(top); el.append(foot); el.classList.add('capturing');
    if (el.offsetWidth > 900) { el.style.width = '900px'; resize(); await new Promise(r => setTimeout(r, 400)); }
    try {
      return await lib.toBlob(el, { pixelRatio: 2, backgroundColor: css('--surface'), cacheBust: false,
        filter: n => !(n.classList?.contains('tools') || n.classList?.contains('more')) });
    } finally {
      top.remove(); foot.remove(); el.classList.remove('capturing');
      if (el.style.width) { el.style.width = ''; resize(); }
    }
  } };
}

/** A number tile as a 1200×630 picture (the size link previews use). */
export function tileOpts(tile) {
  const id = tile.dataset.share, v = $('.v', tile).textContent, k = $('.k', tile).textContent, cmp = $('.cmp', tile)?.textContent;
  return { id, file: shareFile(id), title: `${v} ${k}`, image: () => {
    const W = 1200, HT = 630, F = 'system-ui, -apple-system, "Segoe UI", sans-serif';
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = HT;
    const x = cv.getContext('2d');
    x.fillStyle = css('--surface'); x.fillRect(0, 0, W, HT);
    x.fillStyle = css('--accent'); x.fillRect(0, 0, W, 12);
    const text = (s, px, weight, ink, ty, maxW = W - 160) => { x.font = `${weight} ${px}px ${F}`; x.fillStyle = css(ink); x.fillText(fitText(x, s, maxW), 80, ty); };
    text(shareContext(), 32, 500, '--ink-2', 110);
    text(v, v.length > 8 ? 120 : 180, 700, '--ink', 330);
    text(k, 52, 500, '--ink', 410);
    if (cmp) text(cmp, 36, 400, '--muted', 466);
    x.fillStyle = css('--grid'); x.fillRect(80, 528, W - 160, 2);
    text(siteName(), 26, 600, '--accent', 584);
    x.textAlign = 'right'; x.font = `400 22px ${F}`; x.fillStyle = css('--muted');
    x.fillText('Unofficial fan project · from every episode’s captions', W - 80, 584);
    return new Promise(res => cv.toBlob(res, 'image/png'));
  } };
}

/** The share menu: copy a link that opens the site on this card, download the picture, or the phone's share sheet. */
export function openShare(btn, { id, file, title, image }) {
  closeShare();
  const url = location.origin + location.pathname + hashFor({ card: id });
  const menu = document.createElement('div');
  menu.className = 'share-menu'; menu.setAttribute('role', 'menu');
  const item = (label, fn) => {
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'menuitem'); b.textContent = label;
    b.onclick = async () => {
      b.disabled = true;
      try { await fn(b); } catch (e) { console.error(e); b.textContent = 'Something went wrong'; return; } finally { b.disabled = false; }
    };
    menu.appendChild(b);
    return b;
  };
  item('Copy link', async b => { await navigator.clipboard.writeText(url); b.textContent = 'Link copied ✓'; setTimeout(closeShare, 900); });
  item('Download image', async b => {
    b.textContent = 'Making the picture…';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await image()); a.download = file; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    closeShare();
  });
  if (navigator.canShare?.({ files: [new File([''], file, { type: 'image/png' })] })) {
    item('Share…', async b => {
      b.textContent = 'Making the picture…';
      const f = new File([await image()], file, { type: 'image/png' });
      closeShare();
      await navigator.share({ files: [f], title: `${title} · Hermit Stats`, text: url }).catch(() => { /* cancelled */ });
    });
  }
  document.body.appendChild(menu);
  const r = btn.getBoundingClientRect(), w = menu.offsetWidth;
  menu.style.top = `${r.bottom + scrollY + 6}px`;
  menu.style.left = `${Math.max(8, Math.min(r.right + scrollX - w, document.documentElement.clientWidth - w - 8))}px`;
  menu.querySelector('button').focus();
}

export const closeShare = () => document.querySelector('.share-menu')?.remove();

/** After drawing, scroll to the card or tile a shared link points at, and flash it. */
export function showShared() {
  if (!state.card) return;
  const el = document.querySelector(`[data-panel].on [data-share="${CSS.escape(state.card)}"]`);
  state.card = null;
  writeHash();
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 2200);
}

/** A 1200×630 picture of a Hermit's season (the size link previews use), with Download and Share buttons. */
export function shareCard(slug, doc, img) {
  const m = hermitMetrics()[slug], all = VIDEOS;
  const top = c => { const e = Object.entries(c).filter(([s, n]) => H[s] && s !== slug && n > 0).sort((a, b) => b[1] - a[1])[0]; return e ? `${name(e[0])} (${full(e[1])} times)` : null; };
  const by = {};
  for (const [who, k, c] of namings(all)) if (k === slug && who !== slug) by[who] = (by[who] || 0) + c;
  const facts = [['Signature word', doc?.x?.[0]?.[0]], ['Catchphrase', doc?.p?.[0] ? `“${doc.p[0][0]}”` : null],
    ['Talks about most', top(mentionsBy([slug]))], ['Most talked about by', top(by)]];
  // Split by voice: who they talk with, and how much of that talking is theirs.
  const pal = Object.entries(talksWith(slug, all)).filter(([s, t]) => H[s] && t.sw).sort((a, b) => b[1].sw - a[1].sw)[0];
  if (pal) facts.push(['Talks most with', `${name(pal[0])} (${full(pal[1].sw)} times)`],
    ['Share of the talking with ' + name(pal[0]), `${Math.round(100 * pal[1].mine / ((pal[1].mine + pal[1].theirs) || 1))}%`]);
  const shown = facts.filter(f => f[1]), cols = shown.length > 4 ? 3 : 2;
  const stats = [[fmt(m.videos), 'episodes'], [fmt(Math.round(m.hours)), 'hours of footage'], [fmt(m.words), 'words spoken'], [m.wpm ? m.wpm.toFixed(0) : '—', 'words a minute']];

  const W = 1200, HT = 630, F = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const colW = (W - 128) / cols;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = HT; cv.className = 'share-canvas';
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', `${fullName(slug)}, ${state.coll}: ` + [...stats.map(([v, k]) => `${v} ${k}`), ...shown.map(([k, v]) => `${k} ${v}`)].join(', '));
  const x = cv.getContext('2d');
  x.fillStyle = css('--surface'); x.fillRect(0, 0, W, HT);
  x.fillStyle = color(slug); x.fillRect(0, 0, W, 12);
  if (img) {
    x.save(); x.beginPath(); x.arc(64 + 68, 64 + 68, 68, 0, 2 * Math.PI); x.clip(); x.drawImage(img, 64, 64, 136, 136); x.restore();
  }
  const text = (s, px, weight, ink, tx, ty, maxW) => { x.font = `${weight} ${px}px ${F}`; x.fillStyle = css(ink); x.fillText(maxW ? fitText(x, s, maxW) : s, tx, ty); };
  const left = img ? 232 : 64;
  text(fullName(slug), 64, 700, '--ink', left, 132, W - left - 64);
  text(hermitcraft() ? `Hermitcraft ${state.coll}` : `${season().series}: ${state.coll}`, 30, 400, '--ink-2', left, 180);
  stats.forEach(([v, k], i) => { text(v, 56, 650, '--ink', 64 + i * 272, 306); text(k, 24, 400, '--ink-2', 64 + i * 272, 342, 250); });
  x.fillStyle = css('--grid'); x.fillRect(64, 378, W - 128, 2);
  shown.forEach(([k, v], i) => {
    const fx = 64 + (i % cols) * colW, fy = 428 + Math.floor(i / cols) * 92;
    text(k, 22, 400, '--muted', fx, fy, colW - 24); text(v, cols > 2 ? 28 : 34, 600, '--ink', fx, fy + 40, colW - 24);
  });
  text(siteName(), 22, 600, '--accent', 64, 598);
  x.textAlign = 'right';
  text('From every episode’s captions · unofficial fan project', 20, 400, '--muted', W - 64, 598);

  const file = `hermit-stats-${slug}-${state.coll.toLowerCase().replace(/\W+/g, '-')}.png`;
  const blob = () => new Promise(res => cv.toBlob(res, 'image/png'));
  const wrap = document.createElement('figure');
  wrap.className = 'share';
  const bar = document.createElement('figcaption');
  const dl = document.createElement('button');
  dl.type = 'button'; dl.className = 'ghost'; dl.textContent = 'Download PNG';
  dl.onclick = async () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await blob()); a.download = file; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  bar.appendChild(dl);
  if (navigator.canShare?.({ files: [new File([''], file, { type: 'image/png' })] })) {
    const sh = document.createElement('button');
    sh.type = 'button'; sh.className = 'ghost'; sh.textContent = 'Share…';
    sh.onclick = async () => {
      const f = new File([await blob()], file, { type: 'image/png' });
      navigator.share({ files: [f], title: `${fullName(slug)} · Hermit Stats`, text: location.href }).catch(() => { /* cancelled */ });
    };
    bar.appendChild(sh);
  }
  wrap.append(cv, bar);
  return wrap;
}
