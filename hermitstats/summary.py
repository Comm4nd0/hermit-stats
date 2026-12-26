"""A season in a few sentences: each Hermit's numbers for it (the Seasons tab puts them side by side), and the
headline facts on the Overview, on each Hermit's own page and in its link preview.

Everything here comes from the rows of videos.json and the words files, the way web/stats.js sums them."""

from collections import Counter, defaultdict
from statistics import median

MIN_EPISODES = 3          # fewer episodes than this and a Hermit isn't ranked against the others


def pairs(rows: list[dict]) -> dict[str, Counter]:
    """speaker -> {named Hermit: times}, in anyone's episodes."""
    out = defaultdict(Counter)
    for v in rows:
        out[v["h"]].update(v["m"])
        for g, x in v.get("g", {}).items():
            out[g].update(x["m"])
    return out


def partners(rows: list[dict]) -> dict[str, Counter]:
    """Hermit -> {Hermit: times the talking passed between the two}, in episodes split by voice."""
    out = defaultdict(Counter)
    for v in rows:
        for k, n in v.get("sw", {}).items():
            a, b = k.split("+")
            out[a][b] += n
            out[b][a] += n
    return out


def people(rows: list[dict], words: dict[str, dict], roster: set[str]) -> dict[str, dict]:
    """Each Hermit's season: n episodes, h hours, w words, wpm, r richness (per 100), f fillers per 1,000 words,
    len minutes per episode, v median views, x signature words, p catchphrase, and who they talk about (about),
    are talked about by (by) and talk with (with), each as [Hermit, times]."""
    mine, guest = defaultdict(list), Counter()
    for v in rows:
        mine[v["h"]].append(v)
        for g, x in v.get("g", {}).items():
            guest[g] += x["w"]
    named, talk = pairs(rows), partners(rows)
    by = defaultdict(Counter)
    for a, c in named.items():
        for b, n in c.items():
            by[b][a] += n

    def top(c, slug):
        return next(([k, n] for k, n in c.most_common() if k in roster and k != slug), None)

    out = {}
    for slug, eps in mine.items():
        secs, own = sum(v["dur"] for v in eps), sum(v["w"] for v in eps)
        talking = sum(v.get("os", v["dur"]) for v in eps)
        rich = [v["r"] for v in eps if v["r"] is not None]
        views = [v["v"] for v in eps if v["v"]]
        doc = words.get(slug) or {}
        out[slug] = {
            "n": len(eps), "h": round(secs / 3600, 1), "w": own + guest[slug],
            "wpm": round(own / (talking / 60), 1) if talking else None,
            "r": round(100 * sum(rich) / len(rich), 1) if rich else None,
            "f": round(1000 * sum(sum(v["lex"].get("Fillers", {}).values()) for v in eps) / own, 1) if own else None,
            "len": round(secs / len(eps) / 60, 1), "v": round(median(views)) if views else None,
            "named": sum(n for a, n in by[slug].items() if a != slug),
            "x": [x[0] for x in doc.get("x", [])[:4]], "p": doc["p"][0] if doc.get("p") else None,
            "about": top(named[slug], slug), "by": top(by[slug], slug), "with": top(talk[slug], slug),
        }
    return out


def _nth(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


# What a Hermit can be first at: (key, most, least, how the number reads). A rank from the top or the bottom.
_RANKS = (
    ("wpm", "fastest talker", "slowest talker", "{:.0f} words a minute"),
    ("r", "widest vocabulary", None, "{:.0f} different words in every 100"),
    ("f", "most filler words", "fewest filler words", "{:.0f} in every 1,000 words"),
    ("len", "longest episodes", "shortest episodes", "{:.0f} minutes on average"),
    ("n", "most episodes", None, "{:.0f} this season"),
    ("named", "most talked about", None, "named {:,.0f} times by the others"),
)


def _fact(big: str, small: str, faces: list[str], tab: str = "", card: str = "", ep: str = "", q: str = "") -> dict:
    link = {k: v for k, v in (("tab", tab), ("card", card), ("ep", ep), ("q", q)) if v}
    return {"big": big, "small": small, "faces": faces, **({"to": link} if link else {})}


def season_facts(rows: list[dict], who: dict[str, dict], short: dict[str, str]) -> list[dict]:
    """The season's headlines: who's talked about most, who talks fastest, who talk together most, whose
    catchphrase never misses, and the most watched episode."""
    ranked = {s: p for s, p in who.items() if p["n"] >= MIN_EPISODES}
    out = []
    if ranked and max(p["named"] for p in ranked.values()):
        s = max(ranked, key=lambda s: ranked[s]["named"])
        out.append(_fact(short[s], f"is talked about most: named {ranked[s]['named']:,} times by the others", [s],
                         "mentions", "who-gets-talked-about-most"))
    acts = Counter()
    for v in rows:
        acts.update(v.get("sw", {}))
    acts = [(k.split("+"), n) for k, n in acts.most_common(50) if all(s in short for s in k.split("+"))]
    if acts:
        (a, b), n = acts[0]
        out.append(_fact(f"{short[a]} & {short[b]}", f"are the best double act: {n:,} back-and-forths", [a, b],
                         "conversations", "best-double-acts"))
    fast = [s for s in ranked if ranked[s]["wpm"]]
    if fast:
        s = max(fast, key=lambda s: ranked[s]["wpm"])
        out.append(_fact(short[s], f"talks fastest: {ranked[s]['wpm']:.0f} words a minute", [s], "speech", "speaking-pace"))
    sayers = [s for s in ranked if ranked[s]["p"]]
    if sayers:
        s = max(sayers, key=lambda s: ranked[s]["p"][3] / ranked[s]["n"])
        phrase, _, _, n = ranked[s]["p"]
        out.append(_fact(f"“{phrase}”", f"{short[s]} says it in {n} of {ranked[s]['n']} episodes", [s], "search", q=phrase))
    seen = [v for v in rows if v["v"]]
    if seen:
        v = max(seen, key=lambda v: v["v"])
        out.append(_fact(v["t"], f"is the most watched episode: {v['v'] / 1e6:.1f}M views" if v["v"] >= 1e6
                         else f"is the most watched episode: {v['v']:,} views", [v["h"]], ep=v["id"]))
    return out


def hermit_facts(slug: str, rows: list[dict], who: dict[str, dict], short: dict[str, str]) -> list[dict]:
    """One Hermit's headlines: what they stand out for among the others, who they talk about and with, and
    their catchphrase."""
    p, out = who[slug], []
    ranked = {s: x for s, x in who.items() if x["n"] >= MIN_EPISODES}
    if slug in ranked and len(ranked) > 3:
        best = []
        for key, most, least, reads in _RANKS:
            order = sorted((s for s in ranked if ranked[s][key]), key=lambda s: -ranked[s][key])
            if slug not in order:
                continue
            i = order.index(slug)
            best.append((i, most, reads.format(p[key])))
            if least:
                best.append((len(order) - 1 - i, least, reads.format(p[key])))
        best.sort(key=lambda x: x[0])
        for at, (i, what, reads) in enumerate(best[:2]):
            if i < (3 if at else max(3, len(ranked) // 4)):      # a second one only if it's near the very top
                title = what[0].upper() + what[1:] if i == 0 else f"{_nth(i + 1)} {what}"
                out.append(_fact(title, f"of {len(ranked)} · {reads}", [slug], "speech"))
    if p["p"]:
        phrase, _, _, n = p["p"]
        out.append(_fact(f"“{phrase}”", f"in {n} of {p['n']} episodes", [slug], "search", q=phrase))
    if p["about"]:
        s, n = p["about"]
        out.append(_fact(short[s], f"is who {short[slug]} talks about most: {n:,} times", [s], "mentions"))
    if p["with"]:
        s, n = p["with"]
        out.append(_fact(short[s], f"is who {short[slug]} talks with most: {n:,} back-and-forths", [slug, s], "conversations"))
    if p["by"]:
        s, n = p["by"]
        out.append(_fact(short[s], f"talks about {short[slug]} most: {n:,} times", [s], "mentions"))
    return out[:5]
