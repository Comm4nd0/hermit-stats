/* The blocks the page is built from: small textures drawn here (none of them are Mojang's), and the landscape in the
   header, where every block is an episode and every column a week. */

import { css, longDate, narrow, weekOf, weeks } from './util.js';
import { VIDEOS, comparing, name, openEpisode, people, state } from './store.js';

const TEXELS = 8;
const DIRT = ['#866043', '#79553a', '#966c4a', '#6c4c33'], STONE = ['#7f7f7f', '#747474', '#8a8a8a', '#6b6b6b'];
const GRASS = ['#5f9e3f', '#6fb04c', '#4f8735', '#64a543'];

/** The same "random" numbers every time, so a texture doesn't shimmer when the page is redrawn. */
function dice(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const mix = (hex, to, t) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + parseInt(to.slice(i, i + 2), 16) * t).toString(16).padStart(2, '0')).join('');

function texture(paint, shade) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = TEXELS;
  for (let j = 0; j < TEXELS; j++) for (let i = 0; i < TEXELS; i++) { x.fillStyle = shade(paint(i, j)); x.fillRect(i, j, 1, 1); }
  return c;
}

const speckle = (colours, seed) => { const r = dice(seed); return () => colours[Math.floor(r() * colours.length)]; };

/** Textures for a kind of light. `night`: 0 (noon) to 1. Three of each, so a wall of them doesn't look like wallpaper. */
function textures(night = 0) {
  const shade = h => mix(h, '#0b1130', night), three = f => [1, 2, 3].map(n => texture(f(n), shade));
  const grass = n => {
    const g = speckle(GRASS, n * 7), d = speckle(DIRT, n * 13), r = dice(n * 29), drip = Array.from({ length: TEXELS }, () => 2 + Math.floor(r() * 2));
    return (i, j) => j < drip[i] ? g() : d();
  };
  // A solid block of ore: lit from the top left.
  const ore = c => texture((i, j) => i === 0 || j === 0 ? mix(c, '#ffffff', 0.55) : i === TEXELS - 1 || j === TEXELS - 1 ? mix(c, '#000000', 0.3)
    : i + j === 6 || i + j === 7 ? mix(c, '#ffffff', 0.3) : c, h => h);
  return { grass: three(grass), dirt: three(n => speckle(DIRT, n * 17)), stone: three(n => speckle(STONE, n * 19)), ore };
}

/** A row of grass blocks across a picture (the shared ones). */
export function grassStrip(ctx, y, w, size) {
  const t = textures();
  ctx.imageSmoothingEnabled = false;
  for (let i = 0; i * size < w; i++) ctx.drawImage(t.grass[(i * 7) % 3], i * size, y, size, size);
  ctx.imageSmoothingEnabled = true;
}

/** The wall behind the page: dirt by day, deepslate by night, too faint to get in the way of reading. */
export function paintWall() {
  const c = document.createElement('canvas'), x = c.getContext('2d'), n = 16, px = 4, r = dice(5), page = css('--page');
  c.width = c.height = n * px;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = r();
    x.fillStyle = k < 0.25 ? mix(page, '#000000', 0.2) : k > 0.8 ? mix(page, '#ffffff', 0.05) : page;
    x.fillRect(i * px, j * px, px, px);
  }
  document.documentElement.style.setProperty('--wall', `url(${c.toDataURL()})`);
}

/* ---------------------------------------------------------------- the landscape */

let blocks = [];      // what's drawn: {x, y, w, h, v: the episode} in CSS pixels

/** Where every block goes. Weeks run left to right; a week's episodes fill its columns from the bottom, oldest first.
    The blocks are square, so the number of columns to a week sets how tall it all is: the one nearest `want` wins,
    of those no taller than `most`. */
export function lay(list, W, want, most) {
  const ws = weeks(list), at = Object.fromEntries(ws.map((w, i) => [w, i])), piles = ws.map(() => []);
  for (const v of [...list].sort((a, b) => (a.d || '').localeCompare(b.d || '') || (a.ts || 0) - (b.ts || 0))) if (v.d) piles[at[weekOf(v.d)]].push(v);
  const top = Math.max(1, ...piles.map(p => p.length)), tall = n => Math.ceil(top / n) * W / ((ws.length || 1) * n), off = n => Math.abs(Math.log(tall(n) / want));
  let c = 1;
  while (c < 60 && tall(c) > most) c++;
  while (c < 60 && off(c + 1) < off(c)) c++;
  const n = ws.length * c, size = W / (n || 1), out = [];
  piles.forEach((pile, w) => pile.forEach((v, k) => {
    const col = w * c + k % c, row = Math.floor(k / c);
    out.push({ v, col, row, depth: Math.floor((pile.length - 1 - k % c) / c) - row });
  }));
  return { ws, c, size, height: tall(c), blocks: out };
}

/** Whether a patch of sky is clear of the header's words and the sun: nothing is drawn behind those. */
function openSky() {
  const sky = document.querySelector('.sky').getBoundingClientRect();
  const taken = [...document.querySelectorAll('.top h1 > *, .top p, #theme')].map(e => e.getBoundingClientRect());
  return (x, y, w, h) => !taken.some(r => x < r.right - sky.left + 12 && x + w > r.left - sky.left - 12 && y < r.bottom - sky.top + 4 && y + h > r.top - sky.top - 4);
}

function clouds(x, W, H) {
  const r = dice(11), u = narrow() ? 8 : 14, clear = openSky();
  x.fillStyle = 'rgba(255, 255, 255, 0.42)';
  for (let cx = W * 0.03; cx < W; cx += u * (12 + r() * 10)) {
    const y = Math.round((0.06 + 0.24 * r()) * H / u) * u, w = 7 + Math.floor(r() * 7);
    if (!clear(cx, y, (w + 1) * u, 2 * u)) continue;
    x.fillRect(Math.round(cx), y, w * u, u);
    x.fillRect(Math.round(cx) + 2 * u, y + u, (w - 1) * u, u);
  }
}

function stars(x, W, H) {
  const r = dice(23), clear = openSky();
  for (let k = 0; k < W / 9; k++) {
    const s = r() < 0.15 ? 3 : 2;
    x.fillStyle = `rgba(255, 255, 255, ${(0.25 + 0.65 * r()).toFixed(2)})`;
    const at = r() * W, up = r() * H;
    if (clear(at, up, s, s)) x.fillRect(Math.round(at), Math.round(up), s, s);
  }
}

const FOOT = 24;      // the strip of months under the ground

export function drawLand() {
  const cv = document.getElementById('land'), sky = cv?.parentElement;
  if (!cv || !VIDEOS) return;
  const W = sky.clientWidth, land = narrow() ? lay(VIDEOS, W, 100, 160) : lay(VIDEOS, W, 135, 200), night = document.documentElement.dataset.theme !== 'light';
  sky.style.setProperty('--land', Math.ceil(land.height) + FOOT + 'px');
  const H = sky.clientHeight, dpr = Math.min(3, window.devicePixelRatio || 1), x = cv.getContext('2d');
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  x.scale(dpr, dpr);
  (night ? stars : clouds)(x, W, H - FOOT - land.height * 0.5);
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.imageSmoothingEnabled = false;
  const t = textures(night ? 0.42 : 0), picked = state.ep ? [VIDEOS.find(v => v.id === state.ep)?.h] : state.sel;
  const ores = [1, 2, 3].map(i => t.ore(css(`--ore${i}`))), ground = H - FOOT, px = n => Math.round(n * dpr);
  blocks = land.blocks.map(({ v, col, row, depth }) => {
    // Edges are rounded, not sizes, so neighbours always meet.
    const x0 = px(col * land.size), x1 = px((col + 1) * land.size), y0 = px(ground - (row + 1) * land.size), y1 = px(ground - row * land.size);
    const kind = depth === 0 ? t.grass : depth < 4 ? t.dirt : t.stone, i = picked.indexOf(v.h), hot = state.ep ? v.id === state.ep : i >= 0;
    x.drawImage(hot ? ores[comparing() && !state.ep ? i : 0] : kind[(col * 5 + row * 3) % 3], x0, y0, x1 - x0, y1 - y0);
    if (picked.length && !hot) { x.fillStyle = night ? 'rgba(6, 8, 22, 0.45)' : 'rgba(30, 22, 18, 0.38)'; x.fillRect(x0, y0, x1 - x0, y1 - y0); }
    return { v, x: x0 / dpr, y: y0 / dpr, w: (x1 - x0) / dpr, h: (y1 - y0) / dpr };
  });
  // The months, on the strip the ground stands on.
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.fillStyle = css('--bar-bg'); x.fillRect(0, ground, W, FOOT);
  x.fillStyle = css('--page-ink-2'); x.font = '17px "Jersey 10", sans-serif'; x.textBaseline = 'middle';
  let free = narrow() ? 16 : 24, month = '', year = '';
  land.ws.forEach((w, i) => {
    const at = i * land.c * land.size, m = w.slice(0, 7);
    if (m === month) return;
    month = m;
    if (at < free && i) return;
    const label = new Date(w + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC', ...(w.slice(0, 4) !== year ? { year: 'numeric' } : {}) });
    const tx = Math.max(free, at + 2), wide = x.measureText(label).width;
    if (tx + wide > W - 8) return;
    year = w.slice(0, 4);
    x.fillText(label, tx, ground + FOOT / 2 + 1);
    free = tx + wide + (narrow() ? 14 : 28);
  });
  cv.setAttribute('aria-label', `${state.coll} as a landscape: ${VIDEOS.length} blocks, one for each episode, stacked by the week it came out. The Videos tab lists them.`);
  hideTip();
}

const tipEl = () => document.getElementById('land-tip');
const hideTip = () => { const t = tipEl(); if (t) t.hidden = true; };

const under = e => { const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  return blocks.find(b => px >= b.x && px < b.x + b.w && py >= b.y && py < b.y + b.h); };

function showTip(b) {
  const tip = tipEl(), W = tip.parentElement.clientWidth;
  tip.replaceChildren(Object.assign(document.createElement('b'), { textContent: b.v.t }),
    Object.assign(document.createElement('span'), { textContent: `${name(b.v.h)} · ${longDate(b.v.d)}` }));
  tip.onclick = () => openEpisode(b.v.id);
  tip.hidden = false;
  tip.style.left = `${Math.max(8, Math.min(W - tip.offsetWidth - 8, b.x + b.w / 2 - tip.offsetWidth / 2))}px`;
  tip.style.top = `${Math.max(4, b.y - tip.offsetHeight - 8)}px`;
}

/** Point at a block to see which episode it is, click it to open that episode. A finger is too big for the click, so a
    tap shows the episode's name, and tapping that opens it. */
export function landEvents() {
  const cv = document.getElementById('land');
  cv.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    const b = under(e);
    cv.style.cursor = b ? 'pointer' : '';
    if (b) showTip(b); else hideTip();
  });
  cv.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hideTip(); });
  let touch = false;
  cv.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; });
  cv.addEventListener('click', e => {
    const b = under(e);
    if (!b) hideTip(); else if (touch) showTip(b); else openEpisode(b.v.id);
  });
}

export const landHint = () => `Every block is an episode, stacked by week. Pick ${people()} to find theirs.`;
