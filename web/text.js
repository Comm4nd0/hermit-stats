/* Words in text: the tokenizer and phrase matching (they mirror hermitstats/text.py; tests/js keeps them in
   step), and safe HTML. */

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Phrases that are just sound effects or hesitation: one word repeated ("da da da") or only fillers ("mm hm mm").
const NOISE = new Set(['mm', 'hm', 'hmm', 'mhm', 'um', 'uh', 'ah', 'oh', 'eh', 'huh']);

export const noise = phrase => { const ws = phrase.split(' '); return new Set(ws).size === 1 || ws.every(w => NOISE.has(w)); };
export const slugify = t => t.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function tokenize(s) {
  return (s.toLowerCase().replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/’/g, "'").match(/[a-z0-9]+(?:'[a-z]+)?/g)) || [];
}

export function countPhrase(toks, p) {
  let n = 0;
  outer: for (let i = 0; i + p.length <= toks.length; i++) {
    for (let j = 0; j < p.length; j++) if (toks[i + j] !== p[j]) continue outer;
    n++;
  }
  return n;
}

/** A phrase as whole words in running text: [before, phrase]. */
const phraseRe = (p, flags) => new RegExp(
  `(^|[^a-z0-9'])(${p.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join("[^a-z0-9']+")})(?![a-z0-9'])`, flags);

export function excerpt(text, p, around = 140) {      // the chunk trimmed to the first match, ± ~25 words
  const m = phraseRe(p, 'i').exec(text);       // whole words: "no" isn't the one inside "know"
  const i = m ? m.index + m[1].length : text.toLowerCase().indexOf(p[0]);
  if (i < 0 || text.length <= around * 2) return text;
  const a = Math.max(0, text.lastIndexOf(' ', Math.max(0, i - around))), b = text.indexOf(' ', Math.min(text.length, i + around));
  return (a > 0 ? '… ' : '') + text.slice(a, b < 0 ? undefined : b).trim() + (b > 0 ? ' …' : '');
}

export function highlight(text, p) {
  const re = phraseRe(p, 'gi');
  let out = '', last = 0, m;
  while ((m = re.exec(text))) {
    const s = m.index + m[1].length;
    out += esc(text.slice(last, s)) + '<mark>' + esc(m[2]) + '</mark>';
    last = s + m[2].length;
  }
  return out + esc(text.slice(last));
}
