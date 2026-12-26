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

// Little words whose "plural" or "'s" is another word: "that's" isn't a form of "that" anyone searches for.
const NO_FORMS = new Set('that what who where there here how when why she he it let this his its was has does one'.split(' '));

/** A word with its plural and possessive, whichever of them it is: diamond, diamonds, diamond's. */
export function wordForms(w) {
  const stem = w.replace(/'s$/, '');
  if (stem.length < 3 || NO_FORMS.has(stem) || /'|^\d+$/.test(stem)) return [w];
  const bases = /ies$/.test(stem) && stem.length > 4 ? [stem.slice(0, -3) + 'y', stem.slice(0, -1)]      // berries, but also zombies
    : /(?:ss|x|z|ch|sh)es$/.test(stem) ? [stem.slice(0, -2), stem.slice(0, -1)]      // boxes, but also axes
    : /[^siu]s$/.test(stem) && stem.length > 3 ? [stem.slice(0, -1)] : [stem];
  const plural = b => /[^aeiou]y$/.test(b) ? b.slice(0, -1) + 'ies' : /(?:s|x|z|ch|sh)$/.test(b) ? b + 'es' : b + 's';
  return [...new Set([w, ...bases.flatMap(b => [b, plural(b), b + "'s"])])];
}

/** 32-bit FNV-1a, as hermitstats/index.py: which shard of the search index a word or phrase is in. */
export function keyHash(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** A phrase as whole words in running text: [before, phrase]. `p` is one phrase (its words) or several, any of
    which will do. */
const phraseRe = (p, flags) => {
  const any = (Array.isArray(p[0]) ? [...p].sort((a, b) => b.join(' ').length - a.join(' ').length) : [p])
    .map(ws => ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join("[^a-z0-9']+")).join('|');
  return new RegExp(`(^|[^a-z0-9'])(${any})(?![a-z0-9'])`, flags);
};

export function excerpt(text, p, around = 140) {      // the chunk trimmed to the first match, ± ~25 words
  const m = phraseRe(p, 'i').exec(text);       // whole words: "no" isn't the one inside "know"
  const i = m ? m.index + m[1].length : text.toLowerCase().indexOf([p[0]].flat()[0]);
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
