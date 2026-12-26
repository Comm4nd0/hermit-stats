/* Where the "Who talks about whom" chart puts everyone. Only arithmetic: nothing here touches the page. */

/** Places for a network's nodes that fill a w × h box and never leave it: a small force layout, the same every time
    (ECharts' own spills over the edges). nodes: [{id, size}], links: [[id, id, weight 0-1]] -> {id: [x, y]}. */
export function networkLayout(nodes, links, w, h) {
  const n = nodes.length, at = nodes.map((_, i) => { const a = 2.399963 * i, r = Math.sqrt((i + 0.5) / n); return [r * Math.cos(a), r * Math.sin(a)]; });
  const idx = Object.fromEntries(nodes.map((d, i) => [d.id, i])), k = 1.1 / Math.sqrt(n || 1);
  for (let step = 0; step < 400; step++) {
    const move = at.map(([x, y]) => [-0.35 * x, -0.35 * y]);         // a pull to the middle
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = at[i][0] - at[j][0], dy = at[i][1] - at[j][1], d2 = Math.max(1e-4, dx * dx + dy * dy), f = k * k / d2;
      move[i][0] += dx * f; move[i][1] += dy * f; move[j][0] -= dx * f; move[j][1] -= dy * f;
    }
    for (const [a, b, wt] of links) {
      const i = idx[a], j = idx[b], dx = at[i][0] - at[j][0], dy = at[i][1] - at[j][1], f = (0.25 + wt) * Math.hypot(dx, dy) / k * 0.12;
      move[i][0] -= dx * f; move[i][1] -= dy * f; move[j][0] += dx * f; move[j][1] += dy * f;
    }
    const most = 0.12 * (1 - step / 400) + 0.002;
    at.forEach((p, i) => { const m = Math.hypot(...move[i]) || 1, t = Math.min(m * 0.1, most) / m; p[0] += move[i][0] * t; p[1] += move[i][1] * t; });
  }
  const fit = () => [0, 1].forEach(c => {
    const lo = Math.min(...at.map(p => p[c])), hi = Math.max(...at.map(p => p[c])), span = c ? h : w;
    at.forEach(p => { p[c] = n > 1 && hi > lo ? (p[c] - lo) / (hi - lo) * span : span / 2; });
  });
  fit();
  for (let step = 0; step < 60; step++) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {      // no node on another, or on its name
    const dx = at[i][0] - at[j][0], dy = (at[i][1] - at[j][1]) || 0.01, need = (nodes[i].size + nodes[j].size) / 2 + 8;
    if (Math.abs(dx) < need + 36 && Math.abs(dy) < need) { const push = (need - Math.abs(dy)) / 4 * Math.sign(dy); at[i][1] += push; at[j][1] -= push; }
  }
  fit();
  return Object.fromEntries(nodes.map((d, i) => [d.id, at[i]]));
}

/** Which side of its node each name goes on, so that names keep off each other and off the other nodes.
    nodes: [{id, name, size}], at: networkLayout's places -> {id: 'left' | 'right' | 'top' | 'bottom'}. */
export function labelSides(nodes, at, w, font) {
  const boxes = nodes.map(n => { const [x, y] = at[n.id], r = n.size / 2; return [x - r, y - r, x + r, y + r]; });
  const over = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const sides = {}, placed = [];
  for (const n of [...nodes].sort((a, b) => b.size - a.size)) {
    const [x, y] = at[n.id], r = n.size / 2 + 5, len = n.name.length * font * 0.58, h = font / 2 + 1;
    const spots = { right: [x + r, y - h, x + r + len, y + h], left: [x - r - len, y - h, x - r, y + h],
      bottom: [x - len / 2, y + r, x + len / 2, y + r + 2 * h], top: [x - len / 2, y - r - 2 * h, x + len / 2, y - r] };
    const cost = b => placed.reduce((s, p) => s + 2 * over(b, p), 0) + boxes.reduce((s, p) => s + over(b, p), 0)
      + 20 * (Math.max(0, -20 - b[0]) + Math.max(0, b[2] - w - 20));
    let best = null;
    for (const side of x > w * 0.6 ? ['left', 'right', 'bottom', 'top'] : ['right', 'left', 'bottom', 'top']) {
      const c = cost(spots[side]);
      if (best === null || c < best[1]) best = [side, c];
    }
    sides[n.id] = best[0];
    placed.push(spots[best[0]]);
  }
  return sides;
}
