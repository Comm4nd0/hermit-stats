"""What the page is given besides the numbers: the search index, the headlines, the seasons side by side, and a real
page for every season and Hermit."""

import gzip
import json
import re
import time
from collections import Counter
from pathlib import Path

import pytest

from hermitstats import build, db, pages, summary, text
from hermitstats.config import Collection, Config, Hermit
from hermitstats.index import Index, key_hash

CASES = json.loads((Path(__file__).parent / "fixtures" / "text.json").read_text())       # shared with the page's tests

GRIAN = Hermit("Grian", "@Grian", ["grian"], short="Grian")
MUMBO = Hermit("Mumbo Jumbo", "@ThatMumboJumbo", ["mumbo", "mumbo jumbo"], short="Mumbo")


def test_index_hash_is_the_pages():
    for key, want in CASES["hash"]:
        assert key_hash(key) == want


def _lookup(folder, shards, key):
    return json.loads(gzip.decompress((folder / f"{key_hash(key) % shards}.json.gz").read_bytes())).get(key)


def test_index_counts_words_and_pairs_by_who_said_them(tmp_path):
    ix = Index(tmp_path / "index", ["grian", "mumbo-jumbo"])
    ix.add(0, "grian", [[0, "oh no, oh no!"], [30, "oh dear", "mumbo-jumbo"], [40, "oh well", "?"]])
    ix.add(3, "grian", [[0, "oh"], [30, "no"]])
    ix.add(5, "mumbo-jumbo", [[0, "OH NO"]])
    shards = ix.finish()
    folder = tmp_path / "index"
    assert shards == 1 and [f.name for f in folder.iterdir()] == ["0.json.gz"]
    # episodes as steps from the one before; the unknown voice is left out; a pair isn't made across two chunks
    assert _lookup(folder, shards, "oh") == [[0, 2, 3, 1, 2, 1], [0, 1, 1]]
    assert _lookup(folder, shards, "oh no") == [[0, 2, 5, 1]]
    assert _lookup(folder, shards, "no oh") == [[0, 1]] and _lookup(folder, shards, "well") is None


def test_index_is_the_same_split_into_shards_and_written_in_pieces(tmp_path, monkeypatch):
    from hermitstats import index
    said = [[[0, f"word{e % 7} and word{e % 3} again"], [9, "and again"]] for e in range(40)]

    def every(folder):
        ix = Index(folder, ["grian"])
        for e, chunks in enumerate(said):
            ix.add(e, "grian", chunks)
        n = ix.finish()
        out = {}
        for i in range(n):
            shard = json.loads(gzip.decompress((folder / f"{i}.json.gz").read_bytes()))
            assert all(key_hash(k) % n == i for k in shard)
            out |= shard
        return n, out
    n, whole = every(tmp_path / "a")
    monkeypatch.setattr(index, "SHARD_BYTES", 100)
    monkeypatch.setattr(index, "FLUSH_ROWS", 10)
    m, parts = every(tmp_path / "b")
    assert n == 1 and m > 8 and whole == parts
    want = Counter(w for chunks in said for _, s in chunks for w in text.tokenize(s))
    assert {k: sum(own[1::2]) for k, (own,) in whole.items() if " " not in k} == want


def _row(h, i, **k):
    return {"id": f"{h}{i}", "h": h, "t": f"{h} {i}", "dur": 600, "w": 1000, "m": {}, "lex": {}, "r": 0.4, "v": 100, **k}


def test_people_adds_up_a_season_and_names_who_they_are_with():
    rows = [_row("grian", 1, v=100, m={"mumbo-jumbo": 3}, g={"mumbo-jumbo": {"w": 50, "m": {"grian": 2}}}, os=300, sw={"grian+mumbo-jumbo": 9}),
            _row("grian", 2, v=300, lex={"Fillers": {"um": 20}}), _row("mumbo-jumbo", 1, w=500)]
    docs = {"grian": {"x": [["concrete", 9]], "p": [["good bye", 1, 4, 2]]}, "mumbo-jumbo": {"x": [], "p": []}}
    who = summary.people(rows, docs, {"grian", "mumbo-jumbo"})
    g, m = who["grian"], who["mumbo-jumbo"]
    assert (g["n"], g["w"], g["wpm"], g["v"], g["f"], g["r"]) == (2, 2000, round(2000 / 15, 1), 200, 10.0, 40.0)
    assert m["w"] == 550 and m["f"] == 0                       # with what they say in Grian's episode
    assert g["about"] == ["mumbo-jumbo", 3] and g["by"] == ["mumbo-jumbo", 2] and g["with"] == ["mumbo-jumbo", 9]
    assert g["x"] == ["concrete"] and g["p"][0] == "good bye" and m["p"] is None


def test_headlines_rank_only_those_with_enough_episodes():
    rows = [_row("a", i, w=2000) for i in range(3)] + [_row(h, i) for h in "bcd" for i in range(3)] + [_row("e", 0, w=9000, v=10**7)]
    short = {h: h.upper() for h in "abcde"}
    who = summary.people(rows, {}, set(short))
    season = summary.season_facts(rows, who, short)
    assert {"big": "A", "small": "talks fastest: 200 words a minute", "faces": ["a"],
            "to": {"tab": "speech", "card": "speaking-pace"}} in season       # E is faster, over a single episode
    assert season[-1]["small"] == "is the most watched episode: 10.0M views" and season[-1]["to"] == {"ep": "e0"}
    assert summary.hermit_facts("a", rows, who, short)[0]["big"] == "Fastest talker"
    assert summary.hermit_facts("e", rows, who, short) == []


@pytest.fixture
def site(tmp_path):
    cfg = Config([Collection("Season 11", re.compile("x"), None), Collection("Season 10", re.compile("y"), None)],
                 [GRIAN, MUMBO], None, "https://example.test")
    conn = db.connect(tmp_path / "t.db")
    for h, c in ((GRIAN, "UCg"), (MUMBO, "UCm")):
        db.upsert_channel(conn, c, h.slug, h.name, h.url, None)
        for season in (11, 10):
            for i in range(3):
                vid = f"{c}{season}-{i}"
                db.upsert_video(conn, c, {"id": vid, "title": f"Ep {i} <b>", "upload_date": f"2026{season}0{i + 1}",
                                          "duration": 600, "view_count": 1000, "like_count": 50})
                db.add_to_collection(conn, f"Season {season}", vid, "title")
                db.save_transcript(conn, vid, "auto-captions", "en", [
                    {"start": 20.0 * j, "end": 20.0 * j + 5, "text": s} for j, s in enumerate(["hello mumbo", "grian says diamonds"] * 5)])
    conn.commit()
    return cfg, conn, tmp_path / "site"


def test_every_season_and_hermit_gets_a_page_of_their_own(site):
    cfg, conn, out = site
    build.build(conn, cfg, out, log=lambda *a: None)
    front, season, grian = ((out / p / "index.html").read_text() for p in ("", "season-10", "season-11/grian"))
    assert "<title>Hermit Stats</title>" in front and "<title>Hermitcraft Season 10: who says what | Hermit Stats</title>" in season
    assert "<title>Grian in Hermitcraft Season 11 | Hermit Stats</title>" in grian
    assert '<link rel="canonical" href="https://example.test/season-11/grian/">' in grian
    assert '<meta property="og:url" content="https://example.test/season-11/grian/">' in grian
    assert "Ep 0 &lt;b&gt;" in front and "Ep 0 <b>" not in front
    assert 'href="/season-11/mumbo-jumbo/"' in grian and 'href="/season-10/"' in grian
    # served from any depth, so nothing it asks for may be relative
    assert not [u for u in re.findall(r'(?:src|href)="([^"]+)"', grian) if not re.match(r"/|https?:|#|data:", u)]
    urls = re.findall(r"<loc>(.*?)</loc>", (out / "sitemap.xml").read_text())
    assert len(urls) == 1 + 2 * 3 and all((out / u.removeprefix("https://example.test/") / "index.html").exists() for u in urls)
    history = json.loads((out / "data" / "history.json").read_text())
    assert history["Season 10"]["grian"]["n"] == 3 and set(history) == {"Season 11", "Season 10"}
    facts = json.loads((out / "data" / "season-11" / "facts.json").read_text())
    assert list(facts) == ["", "grian", "mumbo-jumbo"] and facts["grian"]


def test_a_season_that_goes_takes_its_pages_with_it(site):
    cfg, conn, out = site
    build.build(conn, cfg, out, log=lambda *a: None)
    (out / "someone-elses").mkdir()
    (out / "someone-elses" / "index.html").write_text("not ours")
    cfg.collections.pop()
    build.build(conn, cfg, out, log=lambda *a: None)
    assert not (out / "season-10").exists() and (out / "season-11" / "grian" / "index.html").exists()
    assert (out / "someone-elses" / "index.html").read_text() == "not ours"


def test_a_template_without_a_place_for_something_stops_the_build(tmp_path):
    (tmp_path / "index.html").write_text("<title>x</title>")
    with pytest.raises(ValueError, match="description"):
        pages.write(tmp_path / "out", tmp_path, None, [{"name": "Season 11", "slug": "season-11", "series": "Hermitcraft",
                                                        "rows": [], "episodes": 1, "hours": 1, "facts": {"": []}}], [])


def test_likes_keep_the_views_they_were_counted_with(site):
    cfg, conn, out = site
    db.upsert_video(conn, "UCg", {"id": "UCg11-0", "view_count": 9000})       # a playlist: views, no likes
    conn.commit()
    build.build(conn, cfg, out, log=lambda *a: None)
    rows = {v["id"]: v for v in json.loads((out / "data" / "season-11" / "videos.json").read_text())}
    assert (rows["UCg11-0"]["v"], rows["UCg11-0"]["l"], rows["UCg11-0"]["lv"]) == (9000, 50, 1000)
    assert "lv" not in rows["UCg11-1"]


def test_a_few_older_episodes_are_refreshed_each_night(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    monkeypatch.setattr(cli, "REFRESH_OLDER", 2)
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", "@Grian", None)
    now = int(time.time())
    old = time.strftime("%Y%m%d", time.gmtime(now - 200 * 86400))
    for vid, days, season in (("a", 90, 11), ("b", 100, 11), ("c", 80, 11), ("fresh", 10, 11), ("other", 300, 10)):
        db.upsert_video(conn, "UCg", {"id": vid, "title": "Hermitcraft 11: Episode 1", "upload_date": old, "duration": 600,
                                      "view_count": 1, "like_count": 1, "details_at": now - days * 86400})
        db.add_to_collection(conn, f"Season {season}", vid, "title")
        db.save_transcript(conn, vid, "auto-captions", "en", [{"start": 0, "end": 1, "text": "hi"}])
    conn.commit()
    asked = []

    def details(vid, cookies):
        asked.append(vid)
        return {"id": vid, "title": "Hermitcraft 11: Episode 1", "upload_date": old, "duration": 600, "view_count": 5,
                "like_count": 2, "details_at": now}, {}
    monkeypatch.setattr(youtube, "fetch_details", details)
    toml = Path(__file__).parent.parent / "hermits.toml"
    assert cli.main(["--db", str(tmp_path / "t.db"), "--config", str(toml), "sync", "--no-discover",
                     "--whisper", "never", "--pause", "0", "0"]) == 0
    assert sorted(asked) == ["a", "b"]                  # the two longest unseen, of the newest season only
