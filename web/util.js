/* Small helpers with no state: the DOM, numbers, dates. */

export const $ = (s, el = document) => el.querySelector(s);
export const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

export const fmt = n => n == null ? '—' : Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M'
  : Math.abs(n) >= 1e4 ? (n / 1e3).toFixed(0) + 'k' : Math.abs(n) >= 1e3 ? (n / 1e3).toFixed(1) + 'k'
  : Number.isInteger(n) ? String(n) : n.toFixed(1);

export const full = n => n == null ? '—' : Number(n).toLocaleString('en-GB', { maximumFractionDigits: 1 });
export const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
export const hours = s => s / 3600;
export const narrow = () => matchMedia('(max-width: 640px)').matches;      // phone layout
export const ytUrl = (id, t) => `https://www.youtube.com/watch?v=${id}` + (t != null ? `&t=${Math.max(0, t - 2)}s` : '');
export const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export const longDate = d => new Date(typeof d === 'number' ? d * 1000 : d + 'T00:00:00Z')
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function ago(ts) {
  const s = Date.now() / 1000 - ts;
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} minutes ago` : s < 129600 ? `${Math.round(s / 3600)} hours ago` : `${Math.round(s / 86400)} days ago`;
}

export function weekOf(d) {     // Monday of the ISO week, as YYYY-MM-DD
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

export function weeks(list) {
  const ds = list.map(v => v.d).filter(Boolean).sort();
  if (!ds.length) return [];
  const out = [], end = weekOf(ds[ds.length - 1]);
  for (let t = new Date(weekOf(ds[0]) + 'T00:00:00Z'); t.toISOString().slice(0, 10) <= end; t.setUTCDate(t.getUTCDate() + 7))
    out.push(t.toISOString().slice(0, 10));
  return out;
}

export const loadImage = src => !src ? Promise.resolve(null) : new Promise(res => {
  const img = new Image();
  img.onload = () => res(img); img.onerror = () => res(null); img.src = src;
});

/** Shorten text with an ellipsis until it fits maxW on the canvas. */
export function fitText(ctx, s, maxW) {
  if (ctx.measureText(s).width <= maxW) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}
