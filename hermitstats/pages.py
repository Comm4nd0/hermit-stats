"""A real page for every season and every Hermit in it (/season-11/, /season-11/grian/): web/index.html with its own
title, description, preview picture and headline facts, so a shared link says what it's of and a search engine finds
more than one page. The scripts then take over as they do on the front page."""

import json
import re
import shutil
from html import escape
from pathlib import Path
from xml.sax.saxutils import escape as xml_escape

MANIFEST = ".pages"       # the page folders the last build wrote, so a renamed season's can be cleared


def _facts_html(facts: list[dict], avatars: dict[str, str | None]) -> str:
    """The same markup web/tabs.js draws them with, without the links (which need the scripts)."""
    out = []
    for f in facts:
        faces = "".join(f'<img src="/{escape(avatars[s])}" alt="">' for s in f["faces"] if avatars.get(s))
        out.append(f'<li><span class="faces">{faces}</span><span class="fact"><b>{escape(f["big"])}</b> '
                   f'<span>{escape(f["small"])}</span></span></li>')
    return "".join(out)


def _page(html: str, *, title: str, description: str, url: str, image: str | None, facts: str, links: str) -> str:
    """index.html with its head and first screen filled in. Every replacement has to find its place: a template
    that has moved on is an error in the build, not a page with the wrong title."""
    def put(pattern: str, value: str) -> None:
        nonlocal html
        html, n = re.subn(pattern, lambda m: m[1] + value + m[2], html, count=1, flags=re.S)
        if not n:
            raise ValueError(f"web/index.html has nothing matching {pattern}")

    t, d = escape(title), escape(description)
    put(r"(<title>).*?(</title>)", t)
    put(r'(<meta name="description" content=").*?(">)', d)
    put(r'(<meta property="og:title" content=").*?(">)', t)
    put(r'(<meta property="og:description" content=").*?(">)', d)
    put(r'(<meta property="og:url" content=").*?(">)', escape(url))
    put(r'(<link rel="canonical" href=").*?(">)', escape(url))
    if image:      # a Hermit's picture is small and square: a "summary" card, without the front page's big banner
        put(r'(<meta property="og:image" content=").*?(">)', escape(image))
        put(r'(<meta name="twitter:card" content=").*?(">)', "summary")
        html = re.sub(r'<meta property="og:image:(?:width|height|alt)"[^>]*>\n?', "", html)
    put(r'(<ul id="facts"[^>]*>).*?(</ul>)', facts)
    put(r'(<nav id="page-links"[^>]*>).*?(</nav>)', links)
    return html


def write(out: Path, web: Path, site: str | None, seasons: list[dict], hermits: list[dict]) -> int:
    """Write the pages, sitemap.xml and robots.txt, and clear the folders of seasons that are gone. `seasons`:
    [{name, slug, series, rows: episodes, hours, facts: {"" or slug: [...]}}], the front page's first. Returns the
    number of pages."""
    site = (site or "").rstrip("/")
    template = (web / "index.html").read_text()
    by_slug = {h["slug"]: h for h in hermits}
    avatars = {h["slug"]: h["avatar"] for h in hermits}
    urls = []

    def links(season: dict, here: str) -> str:
        """Plain links to the season's other pages, at the foot of the page, for anyone (or anything) without scripts."""
        others = "".join(f' <a href="/{season["slug"]}/{s}/">{escape(by_slug[s]["short"])}</a>'
                         for s in season["facts"] if s and s != here)
        return (f'<a href="/{season["slug"]}/">{escape(_series(season))}</a>:{others}<br>'
                + "Other seasons:" + "".join(f' <a href="/{x["slug"]}/">{escape(x["name"])}</a>'
                                             for x in seasons if x is not season))

    def save(path: str, **fill) -> None:
        dest = out / path / "index.html"
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(_page(template, url=f"{site}/{path}/" if path else f"{site}/", **fill))
        urls.append(f"{site}/{path}/" if path else f"{site}/")

    for i, s in enumerate(seasons):
        what = _series(s)
        for slug, facts in s["facts"].items():
            said = ". ".join(f"{f['big']} {f['small']}" for f in facts[:3])
            html = _facts_html(facts, avatars)
            if not slug:
                fill = {"title": f"{what}: who says what | Hermit Stats", "image": None, "facts": html, "links": links(s, ""),
                        "description": f"{s['episodes']:,} episodes and {s['hours']:,.0f} hours of {what}, counted word by word. {said}."}
                if i == 0:
                    save("", **{**fill, "title": "Hermit Stats"})
                save(s["slug"], **fill)
            else:
                h = by_slug[slug]
                save(f"{s['slug']}/{slug}", title=f"{h['short']} in {what} | Hermit Stats", facts=html, links=links(s, slug),
                     image=f"{site}/{h['avatar']}" if h["avatar"] else None,
                     description=f"{h['short']}’s {what} in numbers. {said}.")

    (out / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "".join(f"<url><loc>{xml_escape(u)}</loc></url>\n" for u in urls) + "</urlset>\n")
    (out / "robots.txt").write_text(f"User-agent: *\nAllow: /\nSitemap: {site}/sitemap.xml\n")
    _clear(out, {s["slug"]: list(s["facts"]) for s in seasons})
    return len(urls)


def _series(s: dict) -> str:
    return f"Hermitcraft {s['name']}" if s["series"] == "Hermitcraft" else f"{s['series']}: {s['name']}"


def _clear(out: Path, now: dict[str, list[str]]) -> None:
    """Remove the pages an earlier build wrote for a season or a Hermit that is no longer there. Only folders in
    its own list are touched."""
    listed = out / MANIFEST
    before = json.loads(listed.read_text()) if listed.exists() else {}
    for season, hermits in before.items():
        if not season:
            continue
        if season not in now:
            shutil.rmtree(out / season, ignore_errors=True)
            continue
        for slug in set(hermits) - set(now[season]) - {""}:
            shutil.rmtree(out / season / slug, ignore_errors=True)
    listed.write_text(json.dumps(now))
