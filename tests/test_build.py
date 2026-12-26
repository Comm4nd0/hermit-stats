import pytest
from pathlib import Path
import json
import sqlite3
from collections import Counter

from hermitstats import build, db, text
from hermitstats.config import Collection, Config, Hermit
from hermitstats.mentions import MentionFinder
import re

HERMITS = [
    Hermit("PearlescentMoon", "@PearlescentMoon", ["pearl", "pearlescent moon"], ["ender pearl", "ender pearls"]),
    Hermit("Mumbo Jumbo", "@ThatMumboJumbo", ["mumbo", "mumbo jumbo"]),
    Hermit("Grian", "@Grian", ["grian"]),
    Hermit("GoodTimesWithScar", "@GoodTimesWithScar", ["scar", "good times with scar"], ["scarred"]),
]


def find(s, skip=None):
    return MentionFinder(HERMITS).find(text.tokenize(s), skip=skip)


# ---------------------------------------------------------------- mentions

def test_adjacent_and_punctuated_mentions():
    assert [s for _, s in find("Grian, Mumbo! Pearl?")] == ["grian", "mumbo-jumbo", "pearlescentmoon"]


def test_multi_word_alias_spans_punctuation_and_case():
    assert [s for _, s in find("GOOD TIMES, with Scar")] == ["goodtimeswithscar"]


def test_exclude_only_blocks_its_own_tokens():
    # "ender pearl" is blocked, but the Pearl right after it is still a mention
    assert [s for _, s in find("an ender pearl for pearl")] == ["pearlescentmoon"]
    assert find("scarred for life, scar") == [(3, "goodtimeswithscar")]


def test_skipped_speaker_alias_is_consumed_not_split():
    # Mumbo saying "mumbo jumbo" isn't a mention, and its second word doesn't start a new match
    assert find("mumbo jumbo here", skip="mumbo-jumbo") == []


def test_possessives_are_not_names():
    # tokenize keeps "grian's" as one token, which isn't an alias: a known undercount, pinned here
    assert find("grian's base") == []


# ---------------------------------------------------------------- episode numbers

def test_episode_number_prefers_explicit_episode_over_season_hash():
    assert build.episode_number("Hermitcraft #11: Episode 4") == 4
    assert build.episode_number("Hermitcraft 11 #11 #4") == 4
    assert build.episode_number("HERMITCRAFT 11 EP.7 - Mega Base") == 7
    assert build.episode_number("Episode #9: The End") == 9


def test_episode_number_ignores_numbers_in_words():
    assert build.episode_number("100 Days of Hermitcraft") is None
    assert build.episode_number("Deep 3 epic builds") is None


# ---------------------------------------------------------------- text helpers used by the build

def test_chunks_merge_and_drop_repeats():
    segs = [{"start": 0, "text": "hello"}, {"start": 1, "text": "hello"}, {"start": 5, "text": "there"},
            {"start": 25, "text": "[Music]"}, {"start": 30, "text": "bye"}, {"start": 31, "text": "now"}]
    # a chunk ends with the first segment 20 s or more after it started
    assert build._chunks(segs) == [[0, "hello there bye"], [31, "now"]]


def test_distinctive_finds_the_overused_word():
    me = Counter({"redstone": 50, "build": 50})
    total = me + Counter({"redstone": 5, "build": 500})
    words = [w for w, z, c in build._distinctive(me, total, min_count=1)]
    assert words[0] == "redstone"


def test_distinctive_n_target_lets_rare_words_be_dropped():
    full = Counter({"goat": 20, **{f"w{i}": 1 for i in range(400)}})
    total = full + Counter({"goat": 2, "cow": 2000})
    trimmed = Counter({"goat": 20})
    assert build._distinctive(trimmed, total, min_count=4, n_target=sum(full.values())) \
        == build._distinctive(full, total, min_count=4)


def test_noise_phrases():
    assert build.is_noise("da da da") and build.is_noise("mm hm") and not build.is_noise("oh no")


def test_catchphrases_prefer_habits_over_topics():
    # 10 episodes: a sign-off in all of them, a project phrase in 3, a Minecraft topic in all
    bi, spread = Counter(), Counter()
    for ep in range(10):
        for p, c in (("good one", 2), ("bone meal", 5)) + ((("pulse extender", 10),) if ep < 3 else ()):
            bi[p] += c
            spread[p] += 1
    others = Counter({"good one": 1, "bone meal": 10, "pulse extender": 1, "the end": 5000})
    tri = Counter({"good one everyone": 15})
    spread["good one everyone"] = 8
    got = build.catchphrases(bi, tri, bi + others, tri + Counter({"good one everyone": 1}), own=set(),
                             spread=spread, episodes=10, min_count=5)
    phrases = [p for p, *_ in got]
    assert phrases[0] == "good one"           # in every episode
    assert "good one everyone" not in phrases  # contains one already picked
    assert "bone meal" not in phrases          # a Minecraft topic
    assert phrases.index("pulse extender") > 0


def test_catchphrases_skip_own_name():
    bi = Counter({"mumbo jumbo": 50})
    got = build.catchphrases(bi, Counter(), bi + Counter({"other": 1000}), Counter(), own={"mumbo", "jumbo"},
                             spread=Counter({"mumbo jumbo": 10}), episodes=10)
    assert got == []


def test_mention_times_follow_segments():
    segs = [{"start": 0.0, "text": "hi"}, {"start": 61.5, "text": "where's Mumbo"}, {"start": 90, "text": "and Grian"}]
    assert build.mention_times(MentionFinder(HERMITS), segs, skip="grian") == [[61, "mumbo-jumbo"]]


def test_week_start():
    assert build.week_start(["20261001", "20261018", "20261012"]) == "20261012"
    assert build.week_start(["20260301"]) == "20260223"   # across a month end
    assert build.week_start([]) is None


def test_reason_never_shows_raw_errors():
    assert build.reason(None) == "Queued for the next run"
    assert build.reason("whisper-wait") == "Waiting for Whisper"
    assert build.reason("ERROR: [youtube] x: Sign in to confirm you're not a bot") == "YouTube bot check"
    assert build.reason("ERROR: Premieres in 3 hours") == "Premiere not started"
    assert build.reason("ERROR: Join this channel to get access to members-only content") == "Members-only"
    assert build.reason("ffmpeg failed on /home/hermit/cache/x.m4a") == "Fetch failed"
    assert build.reason("HTTP Error 429: Too Many Requests") == "YouTube rate limit"
    assert build.reason("ERROR: [youtube] x: Private video. Sign in if you've been granted access") in build.GONE
    assert build.reason("ERROR: [youtube] x: Video unavailable. This video has been removed by the uploader") in build.GONE
    assert build.reason("ERROR: [youtube] x: This live event will begin in a few moments.") not in build.GONE


# ---------------------------------------------------------------- database

def test_connect_adds_new_columns_to_an_old_database(tmp_path):
    path = tmp_path / "old.db"
    old = sqlite3.connect(path)
    old.executescript("""CREATE TABLE videos (id TEXT PRIMARY KEY, channel TEXT NOT NULL, title TEXT);
                         CREATE TABLE transcripts (video_id TEXT PRIMARY KEY, source TEXT NOT NULL, language TEXT,
                                                   text TEXT NOT NULL, segments TEXT NOT NULL);""")
    old.close()
    conn = db.connect(path)
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(videos)")}
    assert {"error", "error_at"} <= cols
    assert "added_at" in {r["name"] for r in conn.execute("PRAGMA table_info(transcripts)")}


def test_errors_are_cleared_by_a_transcript(tmp_path):
    conn = db.connect(tmp_path / "t.db")
    db.upsert_video(conn, "UC1", {"id": "v1", "title": "t"})
    db.set_error(conn, "v1", "whisper-wait")
    assert conn.execute("SELECT error FROM videos").fetchone()[0] == "whisper-wait"
    db.save_transcript(conn, "v1", "auto-captions", "en", [{"start": 0, "end": 1, "text": "hi"}])
    row = conn.execute("SELECT v.error, t.added_at FROM videos v JOIN transcripts t ON t.video_id = v.id").fetchone()
    assert row[0] is None and row[1] > 0


# ---------------------------------------------------------------- the whole build, on a tiny season

def _video(conn, vid, channel, title, date, said):
    db.upsert_video(conn, channel, {"id": vid, "title": title, "upload_date": date, "duration": 600,
                                    "view_count": 1000, "like_count": 50, "timestamp": 0})
    db.add_to_collection(conn, "Season 11", vid, "title")
    db.save_transcript(conn, vid, "auto-captions", "en",
                       [{"start": 20.0 * i, "end": 20.0 * i + 5, "text": line} for i, line in enumerate(said)])


def test_build_writes_every_data_file(tmp_path):
    hermits = HERMITS[1:3]
    cfg = Config([Collection("Season 11", re.compile("x"), None, None, "20251101")], hermits, None, "https://example.test")
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCm", "mumbo-jumbo", "Mumbo", hermits[0].url, None)
    db.upsert_channel(conn, "UCg", "grian", "Grian", hermits[1].url, None)
    for i in range(4):
        _video(conn, f"m{i}", "UCm", f"Hermitcraft 11 Ep {i + 1}", f"2026100{i + 1}",
               ["hello hermits welcome back", "redstone redstone piston", "grian is pranking me", "time to start"] * 5)
        _video(conn, f"g{i}", "UCg", f"Hermitcraft 11: Episode {i + 1}", f"2026100{i + 1}",
               ["hello and welcome", "mumbo mumbo mumbo", "black concrete everywhere", "good bye"] * 5)
    db.upsert_video(conn, "UCg", {"id": "late", "title": "Hermitcraft 11 Ep 5", "upload_date": "20261006"})
    db.add_to_collection(conn, "Season 11", "late", "title")
    db.set_error(conn, "late", "whisper-wait")
    db.set_kv(conn, "last_sync", {"started": 1, "finished": 2})
    conn.commit()

    out = tmp_path / "site"
    r = build.build(conn, cfg, out, log=lambda *a: None)
    assert r == {"videos": 8, "hermits": 2, "bytes": r["bytes"]}

    meta = json.loads((out / "data" / "meta.json").read_text())
    assert meta["week"]["Season 11"]["from"] == "2026-09-28" and meta["week"]["Season 11"]["to"] == "2026-10-04"

    assert meta["seasons"] == [{"name": "Season 11", "slug": "season-11", "series": "Hermitcraft", "index": 1}]
    season = out / "data" / "season-11"
    videos = {v["id"]: v for v in json.loads((season / "videos.json").read_text())}
    assert videos["m0"]["ep"] == 1 and videos["m0"]["m"] == {"grian": 5} and videos["m0"]["a"] > 0
    assert videos["g0"]["m"] == {"mumbo-jumbo": 15}

    ep = json.loads((season / "episodes" / "g0.json").read_text())
    assert ep["mt"][:3] == [[20, "mumbo-jumbo"]] * 3 and ep["tr"][0][1].startswith("hello and welcome")

    words = json.loads((season / "words" / "mumbo-jumbo.json").read_text())
    assert "redstone" in [w for w, *_ in words["x"]]
    assert isinstance(words["p"], list)    # too little speech here for any phrase to clear min_z

    status = json.loads((out / "data" / "status.json").read_text())
    assert status["sync"] == {"started": 1, "finished": 2}
    assert [(w["id"], w["why"]) for w in status["waiting"]] == [("late", "Waiting for Whisper")]
    assert status["counts"] == {"Season 11": {"grian": {"auto-captions": 4}, "mumbo-jumbo": {"auto-captions": 4}}}
    assert (out / "index.html").exists() and (out / "app.js").exists()

    # every data file has a .gz beside it for the server to send as it is
    import gzip
    for f in (out / "data").rglob("*.json"):
        assert gzip.decompress(f.with_name(f.name + ".gz").read_bytes()) == f.read_bytes()
    assert meta["voices"] == []                       # no season here is split by voice
    assert not (out / ".data-new").exists() and not (out / ".data-old").exists()


def test_a_rebuild_swaps_the_data_in_whole_and_clears_what_is_gone(tmp_path):
    cfg = Config([Collection("Season 11", re.compile("x"), None)], HERMITS[2:3], None, None)
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", HERMITS[2].url, None)
    _video(conn, "g1", "UCg", "Hermitcraft 11 Ep 1", "20261001", ["hello there"] * 5)
    conn.commit()
    out = tmp_path / "site"
    (out / "data" / "season-99").mkdir(parents=True)       # a season since renamed
    (out / "data" / "season-99" / "videos.json").write_text("[]")
    (out / "old-page.js").write_text("// a page file since removed from web/")
    (out / ".data-new").mkdir()                             # a build that was killed halfway
    (out / ".data-new" / "junk.json").write_text("{")
    build.build(conn, cfg, out, log=lambda *a: None)
    assert sorted(p.name for p in (out / "data").iterdir() if p.is_dir()) == ["season-11"]
    assert not (out / "old-page.js").exists() and not (out / ".data-new").exists()
    assert not list((out / "data").rglob("junk.json*"))


def test_an_avatar_is_fetched_again_once_it_is_old_and_kept_when_that_fails(tmp_path, monkeypatch):
    import io
    import os
    import urllib.request
    dest = tmp_path / "grian.jpg"
    fetched = []

    def urlopen(url, timeout):
        fetched.append(url)
        return io.BytesIO(b"new")
    monkeypatch.setattr(urllib.request, "urlopen", urlopen)
    assert build._avatar("https://yt3.example/a=s900-c", dest) and dest.read_bytes() == b"new"
    assert fetched == ["https://yt3.example/a=s176-c"]
    assert build._avatar("https://yt3.example/a=s900-c", dest) and len(fetched) == 1      # fresh: left alone
    old = dest.stat().st_mtime - (build.AVATAR_DAYS + 1) * 86400
    os.utime(dest, (old, old))
    dest.write_bytes(b"old"); os.utime(dest, (old, old))
    monkeypatch.setattr(urllib.request, "urlopen", lambda url, timeout: (_ for _ in ()).throw(OSError("offline")))
    assert build._avatar("https://yt3.example/a=s900-c", dest) and dest.read_bytes() == b"old"   # kept
    assert not dest.with_suffix(".part").exists()
    monkeypatch.setattr(urllib.request, "urlopen", urlopen)
    assert build._avatar("https://yt3.example/a=s900-c", dest) and dest.read_bytes() == b"new"
    assert not build._avatar(None, tmp_path / "nobody.jpg")


def test_discovery_never_holds_a_write_across_youtube_requests(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    calls = []

    def request(result):
        def fake(*a, **k):
            calls.append(conn.in_transaction)
            return result
        return fake
    vids = [{"id": f"v{i}", "title": f"Hermitcraft 11 Ep {i}", "upload_date": "20260101"} for i in range(3)]
    monkeypatch.setattr(youtube, "channel_playlists", request(
        {"id": "UCg", "name": "Grian", "avatar_url": None,
         "playlists": [("PL1", "Hermitcraft 11"), ("PL2", "Hermitcraft Season 11 part 2")]}))
    monkeypatch.setattr(youtube, "list_playlist", request(vids))
    monkeypatch.setattr(youtube, "list_uploads", request(vids + [{"id": "new", "title": "Hermitcraft 11 Ep 9", "upload_date": "20260102"}]))
    pattern = re.compile(r"hermitcraft.*11", re.I)
    cfg = Config([Collection("Season 11", pattern, pattern), Collection("Season 11b", pattern, pattern)],
                 [HERMITS[2]], None, None)
    assert cli._discover(conn, cfg, HERMITS[2], None) == 8
    assert len(calls) == 6 and not any(calls)     # no uncommitted write while YouTube was asked
    assert not conn.in_transaction


def test_discovery_skips_collections_the_channel_is_not_in(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: {
        "id": "UCm", "name": "Martyn", "avatar_url": None, "playlists": [("PL1", "Hermitcraft 11"), ("PL2", "Nice Life")]})
    monkeypatch.setattr(youtube, "list_playlist", lambda pid, *a, **k: [{"id": pid, "title": "Ep 1", "upload_date": "20251205"}])
    monkeypatch.setattr(youtube, "list_uploads", lambda *a, **k: [])
    martyn = Hermit("InTheLittleWood", "@martyn", ["martyn"], only_listed=True)
    cfg = Config([Collection("Season 11", re.compile("hermitcraft"), None),
                  Collection("Nice Life", re.compile("nice life", re.I), None, members=["inthelittlewood"])],
                 [martyn], None, None)
    assert cli._discover(conn, cfg, martyn, None) == 1
    assert [r[0] for r in conn.execute("SELECT collection FROM collection_videos")] == ["Nice Life"]


def test_each_season_gets_its_own_folder_and_empty_ones_are_left_out(tmp_path):
    grian = HERMITS[2]
    cfg = Config([Collection("Season 11", re.compile("x"), None, None, "20251101"),
                  Collection("Final Life", re.compile("x"), None, series="Life Series"),
                  Collection("Nice Life", re.compile("x"), None, None, "20251115", "20260131", "Life Series")],
                 [grian], None, None)
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", grian.url, None)
    _video(conn, "hc", "UCg", "Hermitcraft 11 Ep 1", "20251201", ["hello hermits"] * 5)
    _video(conn, "nl", "UCg", "Nice Life: Episode 1", "20251205", ["hello players"] * 5)
    db.add_to_collection(conn, "Nice Life", "nl", "title")
    _video(conn, "late", "UCg", "Nice Life reupload", "20260601", ["hello again"] * 5)
    db.add_to_collection(conn, "Nice Life", "late", "title")
    conn.commit()
    out = tmp_path / "site"
    (out / "data" / "words").mkdir(parents=True)        # an old flat layout is cleared away
    build.build(conn, cfg, out, log=lambda *a: None)
    meta = json.loads((out / "data" / "meta.json").read_text())
    assert meta["collections"] == ["Season 11", "Nice Life"]
    assert [v["id"] for v in json.loads((out / "data" / "nice-life" / "videos.json").read_text())] == ["nl"]
    assert not (out / "data" / "words").exists()


def test_a_name_is_respelled_only_in_seasons_its_owner_is_in(tmp_path):
    grian = HERMITS[2]
    martyn = Hermit("InTheLittleWood", "@martyn", ["martyn", "martin"], only_listed=True,
                    respell={"martin": "martyn"})
    cfg = Config([Collection("Season 11", re.compile("x"), None),
                  Collection("Nice Life", re.compile("x"), None, members=["grian", "inthelittlewood"])],
                 [grian, martyn], None, None)
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", grian.url, None)
    _video(conn, "hc", "UCg", "Hermitcraft 11 Ep 1", "20251201", ["my aston martin"] * 5)
    _video(conn, "nl", "UCg", "Nice Life: Episode 1", "20251205", ["hey martin"] * 5)
    db.add_to_collection(conn, "Nice Life", "nl", "title")
    conn.commit()
    out = tmp_path / "site"
    build.build(conn, cfg, out, log=lambda *a: None)
    data = out / "data"
    assert "martin" in "".join(f.read_text() for f in (data / "season-11" / "episodes").glob("*.json"))
    life = "".join(f.read_text() for f in (data / "nice-life" / "episodes").glob("*.json"))
    assert "hey martyn" in life and "martin" not in life
    words = json.loads((data / "nice-life" / "words" / "grian.json").read_text())
    assert ["martyn", 5] in words["w"]
    assert json.loads((data / "nice-life" / "videos.json").read_text())[0]["m"] == {"inthelittlewood": 5}
    seasons = json.loads((data / "meta.json").read_text())["seasons"]
    assert [s.get("respell") for s in seasons] == [None, {"martin": "martyn"}]


def test_life_series_players_are_hermits_or_friends_of_the_hermits(tmp_path):
    from hermitstats import config
    (tmp_path / "h.toml").write_text('''
[[collection]]
name = "Season 11"
playlist = "x"
[[collection]]
name = "Wild Life"
series = "Life Series"
playlist = "x"
members = ["Grian", "InTheLittleWood"]
[[hermit]]
name = "Grian"
channel = "@Grian"
[[hermit]]
name = "InTheLittleWood"
short = "Martyn"
channel = "@martyn"
only_listed = true
''')
    cfg = config.load(tmp_path / "h.toml")
    assert [(h.short, h.hermit) for h in cfg.hermits] == [("Grian", True), ("Martyn", False)]
    conn = db.connect(tmp_path / "t.db")
    for h, ch in zip(cfg.hermits, ("UCg", "UCm")):
        db.upsert_channel(conn, ch, h.slug, h.name, h.url, None)
        _video(conn, f"{ch}1", ch, "Wild Life Ep 1", "20241101", ["hello everyone"] * 5)
        db.add_to_collection(conn, "Wild Life", f"{ch}1", "title")
    conn.commit()
    out = tmp_path / "site"
    build.build(conn, cfg, out, log=lambda *a: None)
    meta = json.loads((out / "data" / "meta.json").read_text())
    assert meta["teams"]["Wild Life"] == {"Hermits": ["grian"], "Friends of the Hermits": ["inthelittlewood"]}
    assert "Season 11" not in meta["teams"]
    assert {h["slug"]: h["hermit"] for h in meta["hermits"]} == {"grian": True, "inthelittlewood": False}


def test_update_runs_build_on_every_season(monkeypatch):
    from hermitstats import cli
    ran = []
    for name in ("cmd_sync", "cmd_build", "cmd_push"):
        monkeypatch.setattr(cli, name, lambda args, name=name: ran.append((name, args.season, args.hours)) or 0)
    assert cli.main(["update"]) == 0
    assert ran == [("cmd_sync", None, 6), ("cmd_build", None, 6), ("cmd_push", None, 6)]   # 6 h, then build and push
    ran.clear()
    assert cli.main(["update", "--hours", "2"]) == 0 and ran[0] == ("cmd_sync", None, 2)


def test_sync_stops_when_its_hours_are_up_so_the_site_still_gets_built(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", "@Grian", None)
    for i in range(3):
        db.upsert_video(conn, "UCg", {"id": f"v{i}", "title": f"Hermitcraft 11: Episode {i}", "upload_date": "20260101"})
        db.add_to_collection(conn, "Season 11", f"v{i}", "title")
    conn.commit()
    monkeypatch.setattr(youtube, "fetch_details", lambda vid, cookies: pytest.fail("still fetching"))
    toml = Path(__file__).parent.parent / "hermits.toml"
    assert cli.main(["--db", str(tmp_path / "t.db"), "--config", str(toml), "sync", "--no-discover",
                     "--no-refresh", "--whisper", "never", "--hours", "1e-9"]) == 0
    assert not db.has_transcript(conn, "v0")


def _sync(tmp_path, *extra):
    from hermitstats import cli
    toml = Path(__file__).parent.parent / "hermits.toml"
    return cli.main(["--db", str(tmp_path / "t.db"), "--config", str(toml), "sync", "--no-discover", "--no-refresh",
                     "--whisper", "never", "--pause", "0", "0", *extra])


def test_private_videos_rest_a_week_between_tries_and_are_not_failures(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", "@Grian", None)
    for vid in ("gone", "fine", "broken"):
        db.upsert_video(conn, "UCg", {"id": vid, "title": "Hermitcraft 11: Episode 1", "upload_date": "20260101"})
        db.add_to_collection(conn, "Season 11", vid, "title")
    conn.commit()
    asked = []

    def details(vid, cookies):
        asked.append(vid)
        if vid == "gone":
            raise RuntimeError("ERROR: [youtube] gone: Private video. Sign in if you've been granted access")
        if vid == "broken":
            raise RuntimeError("ERROR: something else went wrong")
        return {"id": vid, "title": "Hermitcraft 11: Episode 1", "upload_date": "20260101", "duration": 600,
                "details_at": 1}, {}
    monkeypatch.setattr(youtube, "fetch_details", details)
    monkeypatch.setattr(cli, "from_captions", lambda *a, **k: ("auto-captions", "en", [{"start": 0, "end": 1, "text": "hi"}]))

    assert _sync(tmp_path) == 0
    run = db.get_kv(conn, "last_sync")
    assert sorted(asked) == ["broken", "fine", "gone"]
    assert (run["todo"], run["processed"], run["transcribed"], run["failed"], run["gone"]) == (3, 1, 1, 1, 1)

    asked.clear()                       # the next night: the private one rests, the other failure is tried again
    assert _sync(tmp_path) == 0
    run = db.get_kv(conn, "last_sync")
    assert asked == ["broken"] and (run["todo"], run["failed"], run["gone"]) == (1, 1, 0)

    asked.clear()                       # a week on (or when asked to), it's tried again
    conn.execute("UPDATE videos SET error_at = error_at - 8 * 86400 WHERE id = 'gone'")
    conn.commit()
    assert _sync(tmp_path) == 0 and sorted(asked) == ["broken", "gone"]
    asked.clear()
    assert _sync(tmp_path, "--retry-gone") == 0 and sorted(asked) == ["broken", "gone"]


def test_sync_keeps_only_a_few_fetches_ahead_of_the_saving(tmp_path, monkeypatch):
    import threading
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCg", "grian", "Grian", "@Grian", None)
    for i in range(12):
        db.upsert_video(conn, "UCg", {"id": f"v{i}", "title": "Hermitcraft 11: Episode 1", "upload_date": "20260101"})
        db.add_to_collection(conn, "Season 11", f"v{i}", "title")
    conn.commit()
    lock, fetched, saved, ahead = threading.Lock(), [0], [0], [0]

    def details(vid, cookies):
        with lock:
            fetched[0] += 1
            ahead[0] = max(ahead[0], fetched[0] - saved[0])
        return {"id": vid, "title": "t", "upload_date": "20260101", "duration": 600}, {}

    def save(conn, vid, *a):
        import time
        time.sleep(0.02)                # saving (or Whisper) is the slow part
        with lock:
            saved[0] += 1
        real_save(conn, vid, *a)
    real_save = db.save_transcript
    monkeypatch.setattr(youtube, "fetch_details", details)
    monkeypatch.setattr(cli, "from_captions", lambda *a, **k: ("auto-captions", "en", [{"start": 0, "end": 1, "text": "hi"}]))
    monkeypatch.setattr(db, "save_transcript", save)
    assert _sync(tmp_path, "--workers", "2") == 0
    assert saved[0] == 12 and all(db.has_transcript(conn, f"v{i}") for i in range(12))
    assert ahead[0] <= 2 + 2 + 1        # workers + 2 in hand, plus the one being saved


def test_only_one_build_or_push_of_a_site_at_a_time(tmp_path):
    import fcntl
    from hermitstats import cli
    out = tmp_path / "site"
    with cli._site_lock(out):
        with open(tmp_path / ".site.lock") as f, pytest.raises(BlockingIOError):
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    with open(tmp_path / ".site.lock") as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)      # released


def test_an_ended_season_is_swept_once_for_episodes_left_out_of_the_playlist(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: {
        "id": "UCb", "name": "Beef", "avatar_url": None, "playlists": [("PL8", "Hermitcraft 8")]})
    monkeypatch.setattr(youtube, "list_playlist", lambda *a, **k: [{"id": "e1", "title": "Hermitcraft 8 Episode 1", "upload_date": "20210709"}])
    listed = []

    def uploads(url, latest=None, cookies=None):
        listed.append(latest)
        return [{"id": "e12", "title": "Secret Booth! - HERMITCRAFT 8 - Episode 12", "upload_date": "20211020"},
                {"id": "e1", "title": "Hermitcraft 8 Episode 1", "upload_date": "20210709"}]
    monkeypatch.setattr(youtube, "list_uploads", uploads)
    pattern = re.compile(r"hermitcraft\s*8", re.I)
    beef = Hermit("VintageBeef", "@VintageBeef", ["beef"])
    cfg = Config([Collection("Season 8", pattern, pattern, None, "20210615", "20220405")], [beef], None, None)
    assert cli._discover(conn, cfg, beef, None) == 2
    assert cli._discover(conn, cfg, beef, None) == 2
    assert listed == [None, cli.RECENT_UPLOADS]      # every upload the first time, only the newest after
    assert dict(conn.execute("SELECT video_id, via FROM collection_videos")) == {"e1": "playlist:PL8", "e12": "title"}


def test_episodes_left_out_of_a_season_playlist_are_listed_on_the_status_page(tmp_path):
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCb", "vintagebeef", "Beef", "@VintageBeef", None)
    db.upsert_playlist(conn, "PL8", "UCb", "Hermitcraft 8", "Season 8")
    for vid, title, day in [("e1", "Hermitcraft 8 Episode 1", "20210709"), ("e12", "Secret Booth! - HERMITCRAFT 8 - Episode 12", "20211020"),
                            ("vod", "VOD: planning call", "20211101"), ("s7", "Hermitcraft 8 years on", "20200301")]:
        db.upsert_video(conn, "UCb", {"id": vid, "title": title, "upload_date": day})
        db.add_to_collection(conn, "Season 8", vid, "title")
    db.add_to_collection(conn, "Season 8", "e1", "playlist:PL8")     # found by title first, in the playlist after
    pattern = re.compile(r"hermitcraft\s*8", re.I)
    cfg = Config([Collection("Season 8", pattern, pattern, None, "20210615", "20220405")],
                 [Hermit("VintageBeef", "@VintageBeef", ["beef"])], None, None)
    assert conn.execute("SELECT via FROM collection_videos WHERE video_id = 'e1'").fetchone()[0] == "playlist:PL8"
    # the renamed import and the upload from before the season aren't playlist mistakes
    assert [(u["id"], u["h"], u["c"]) for u in build.status(conn, cfg)["unlisted"]] == [("e12", "vintagebeef", "Season 8")]


def test_discovery_drops_title_matches_that_skip_now_rules_out(tmp_path, monkeypatch):
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: {"id": "UCj", "name": "Joe", "avatar_url": None, "playlists": []})
    monkeypatch.setattr(youtube, "list_uploads", lambda *a, **k: [{"id": "ep", "title": "Hermitcraft 9 ep 4", "upload_date": None}])
    db.upsert_channel(conn, "UCj", "joe-hills", "Joe", "@joe", None)
    for vid, title in [("ep", "Hermitcraft 9 ep 4"), ("vod", "VOD: planning call on HermitCraft 9")]:
        db.upsert_video(conn, "UCj", {"id": vid, "title": title})
        db.add_to_collection(conn, "Season 9", vid, "title")
    pattern = re.compile(r"hermitcraft\s*9", re.I)
    joe = Hermit("Joe Hills", "@joe", ["joe"])
    cfg = Config([Collection("Season 9", pattern, pattern, re.compile(r"\bvod\b", re.I))], [joe], None, None)
    assert cli._discover(conn, cfg, joe, None) == 1
    assert [r[0] for r in conn.execute("SELECT video_id FROM collection_videos")] == ["ep"]


def test_a_video_from_outside_its_seasons_is_not_transcribed(monkeypatch):
    from types import SimpleNamespace
    from hermitstats import cli, youtube
    monkeypatch.setattr(youtube, "fetch_details", lambda vid, cookies: ({"id": vid, "upload_date": "20170101"}, {}))
    monkeypatch.setattr(cli, "from_captions", lambda *a, **k: pytest.fail("fetched captions"))
    s1 = Collection("Season 1", re.compile("x"), None, None, "20120408", "20130707")
    args = SimpleNamespace(pause=(0, 0), cookies=None, cookies_from_browser=None, whisper="fallback", lang="en")
    assert cli._fetch("v", True, [s1], args)[3] is False


def test_side_series_stay_out_even_from_a_season_playlist(tmp_path, monkeypatch):
    from hermitstats import cli, config, youtube
    conn = db.connect(tmp_path / "t.db")
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: {
        "id": "UCi", "name": "Iskall", "avatar_url": None, "playlists": [("PL9", "HermitCraft 9")]})
    monkeypatch.setattr(youtube, "list_playlist", lambda *a, **k: [
        {"id": t, "title": t, "upload_date": None} for t in
        ("HermitCraft 4 | 12 | Tree farm", "HermitCraft UHC X: - 1 - Lost in Swamps", "Hunt The Hermit - #1 - [HermitCraft Special UHC]",
         "Hermitcraft 5 - Ep. 103: Thoughts On Hermit Quest S2", "Hermitcraft 6: LIVE BIG DIG!")])
    monkeypatch.setattr(youtube, "list_uploads", lambda *a, **k: [])
    cfg = config.load(Path(__file__).parent.parent / "hermits.toml")
    iskall = cfg.hermit("Iskall85")
    cfg.collections = [c for c in cfg.collections if c.name == "Season 9"]
    cfg.collections[0].members = [iskall.slug]
    cli._discover(conn, cfg, iskall, None)
    assert sorted(r[0] for r in conn.execute("SELECT video_id FROM collection_videos")) == [
        "HermitCraft 4 | 12 | Tree farm", "Hermitcraft 5 - Ep. 103: Thoughts On Hermit Quest S2", "Hermitcraft 6: LIVE BIG DIG!"]



def test_streams_stay_out_even_from_a_season_playlist(tmp_path, monkeypatch):
    from hermitstats import cli, config, youtube
    conn = db.connect(tmp_path / "t.db")
    db.upsert_video(conn, "UCx", {"id": "old-vod", "title": "HermitCraft 7: Ever Given Interior", "upload_date": None})
    db.add_to_collection(conn, "Season 7", "old-vod", "title")      # found before streams were left out
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: {
        "id": "UCx", "name": "xB", "avatar_url": None, "playlists": [("PL7", "Hermitcraft 7")]})
    monkeypatch.setattr(youtube, "list_playlist", lambda *a, **k: [
        {"id": t, "title": t, "upload_date": None, "duration": d} for t, d in
        (("HermitCraft 7 | Full Stream | 3/29/20", 186 * 60), ("Hermitcraft 7: LIVE - END BUSTING", 209 * 60),
         ("HermitCraft 5 StreamCast | FOR THE HORDE! | #1", 29 * 60), ("I Live in Half of a House! :: Hermitcraft 7", 20 * 60),
         ("Hermitcraft 7: Concrete Marathon", 180 * 60), ("Hermitcraft 7: Tree farm", 25 * 60))])
    monkeypatch.setattr(youtube, "list_uploads", lambda *a, **k: [])
    # On the channel's Live or Shorts tab.
    monkeypatch.setattr(youtube, "not_episode_ids", lambda *a, **k: {"Hermitcraft 7: Concrete Marathon", "old-vod"})
    cfg = config.load(Path(__file__).parent.parent / "hermits.toml")
    xb = cfg.hermit("xBCrafted")
    cfg.collections = [c for c in cfg.collections if c.name == "Season 7"]
    cli._discover(conn, cfg, xb, None)
    assert sorted(r[0] for r in conn.execute("SELECT video_id FROM collection_videos")) == [
        "HermitCraft 5 StreamCast | FOR THE HORDE! | #1", "Hermitcraft 7: Tree farm", "I Live in Half of a House! :: Hermitcraft 7"]


def test_long_audio_is_transcribed_in_pieces():
    # A 2 h stream in one go needs more memory than the box has.
    import numpy as np
    from types import SimpleNamespace
    from hermitstats.transcribe import Whisper

    calls = []

    class Model:
        def transcribe(self, audio, language=None, vad_filter=True):
            calls.append((len(audio), language))
            return [SimpleNamespace(start=1.0, end=2.0, text=" hi ")], SimpleNamespace(language="en")

    segs, info = Whisper._run(Model(), np.zeros(16000 * 25), chunk_s=10)
    assert calls == [(160000, None), (160000, "en"), (80000, "en")]
    assert [s["start"] for s in segs] == [1.0, 11.0, 21.0]
    assert info.language == "en"


def test_paused_seasons_are_not_loaded_and_their_hermits_not_searched(tmp_path, monkeypatch):
    from hermitstats import cli, config, youtube
    cfg = config.load(Path(__file__).parent.parent / "hermits.toml")
    assert "Season 1" not in [c.name for c in cfg.collections] and "Season 7" in [c.name for c in cfg.collections]
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: pytest.fail("searched"))
    assert cli._discover(db.connect(tmp_path / "t.db"), cfg, cfg.hermit("Generikb"), None) == 0


def test_someone_elses_video_in_a_hermits_playlist_is_not_theirs(tmp_path, monkeypatch):
    # iJevin saved Porch Archive's Short to his Hermitcraft 11 playlist; an Archive reupload still counts.
    from hermitstats import cli, youtube
    conn = db.connect(tmp_path / "t.db")
    db.upsert_video(conn, "UCj", {"id": "porch", "title": "This Cop Did The Impossible", "upload_date": None})
    db.add_to_collection(conn, "Season 11", "porch", "playlist:PL11")      # credited to Jevin before the check
    monkeypatch.setattr(youtube, "channel_playlists", lambda *a, **k: {
        "id": "UCj", "name": "iJevin", "avatar_url": None, "playlists": [("PL11", "Hermitcraft 11")]})
    monkeypatch.setattr(youtube, "list_playlist", lambda *a, **k: [
        {"id": "ep", "title": "Hermitcraft 11 Ep 1", "upload_date": None, "channel_id": "UCj", "uploader_id": "@iJevin"},
        {"id": "porch", "title": "This Cop Did The Impossible", "upload_date": None, "channel_id": "UCp", "uploader_id": "@PorchArchlve"},
        {"id": "arch", "title": "Hermitcraft 11 Ep 2", "upload_date": None, "channel_id": "UCa", "uploader_id": "@TheHermitcraftArchive"},
        {"id": "old", "title": "Hermitcraft 11 Ep 3", "upload_date": None}])
    monkeypatch.setattr(youtube, "list_uploads", lambda *a, **k: [])
    pattern = re.compile(r"hermitcraft\s*11", re.I)
    jevin = Hermit("iJevin", "@iJevin", ["jevin"])
    cfg = Config([Collection("Season 11", pattern, None)], [jevin], None, None, ["thehermitcraftarchive"])
    cli._discover(conn, cfg, jevin, None)
    assert sorted(r[0] for r in conn.execute("SELECT video_id FROM collection_videos")) == ["arch", "ep", "old"]


# ---------------------------------------------------------------- who's speaking

def test_other_hermits_heard_in_an_episode_get_their_own_words_and_mentions(tmp_path):
    hermits = HERMITS[1:3]
    cfg = Config([Collection("Season 11", re.compile("x"), None, None, "20251101")], hermits, None, None)
    conn = db.connect(tmp_path / "t.db")
    db.upsert_channel(conn, "UCm", "mumbo-jumbo", "Mumbo", hermits[0].url, None)
    db.upsert_channel(conn, "UCg", "grian", "Grian", hermits[1].url, None)
    _video(conn, "m1", "UCm", "Hermitcraft 11 Ep 1", "20261001", ["redstone redstone", "grian help me"] * 5)
    _video(conn, "g1", "UCg", "Hermitcraft 11 Ep 1", "20261001", ["concrete concrete", "mumbo come here"] * 5)
    # In Grian's episode Mumbo talks too (and names Grian), and a voice nobody knows says something.
    db.save_speech(conn, "g1", [[0, 9, "grian", "concrete concrete mumbo come here"],
                                [10, 19, "mumbo-jumbo", "grian look at this redstone"],
                                [20, 25, None, "buy our merch"]],
                   {"grian": 300, "mumbo-jumbo": 60, "?": 5})
    conn.commit()
    out = tmp_path / "site"
    build.build(conn, cfg, out, log=lambda *a: None)
    season = out / "data" / "season-11"
    videos = {v["id"]: v for v in json.loads((season / "videos.json").read_text())}
    g1 = videos["g1"]
    assert g1["w"] == 5 and g1["m"] == {"mumbo-jumbo": 1}                 # only Grian's own words
    assert g1["g"] == {"mumbo-jumbo": {"w": 5, "m": {"grian": 1}}}
    assert g1["sp"] == {"grian": 300, "mumbo-jumbo": 60, "?": 5}
    assert "sp" not in videos["m1"] and videos["m1"]["w"] == 25           # no voice data: as before
    # pace is over the time others weren't talking: 600 s less Mumbo's 60 (the page sums "os" the same way)
    assert g1["os"] == 540 and g1["wpm"] == round(5 / (540 / 60), 1) and "os" not in videos["m1"]
    assert json.loads((out / "data" / "meta.json").read_text())["voices"] == ["Season 11"]
    mumbo = json.loads((season / "words" / "mumbo-jumbo.json").read_text())
    assert mumbo["n"] == 25 + 5 and dict(mumbo["w"])["redstone"] == 11
    grian = json.loads((season / "words" / "grian.json").read_text())
    assert "merch" not in dict(grian["w"])
    chunks = json.loads((season / "episodes" / "g1.json").read_text())["tr"]
    assert chunks == [[0, "concrete concrete mumbo come here"], [10, "grian look at this redstone", "mumbo-jumbo"],
                      [20, "buy our merch", "?"]]
    mt = json.loads((season / "episodes" / "g1.json").read_text())["mt"]
    assert mt == [[0, "mumbo-jumbo"], [10, "grian", "mumbo-jumbo"]]


def test_caption_words_keep_their_times():
    from hermitstats import speakers
    data = {"events": [{"tStartMs": 1000, "dDurationMs": 3000, "segs": [{"utf8": "hello"}, {"utf8": " there", "tOffsetMs": 500}]},
                       {"tStartMs": 4000, "segs": [{"utf8": "\n"}]},
                       {"tStartMs": 5000, "dDurationMs": 2000, "segs": [{"utf8": "a manual line"}]}]}
    assert speakers.caption_words(data) == [[1.0, "hello"], [1.5, "there"], [5.0, "a"], [5.67, "manual"], [6.33, "line"]]


def test_words_go_to_the_voice_speaking_and_runs_join_up():
    import numpy as np
    from hermitstats import speakers
    times = np.array([[0, 1.5], [0.75, 2.25], [1.5, 3.0], [10, 11.5]])
    labels = ["grian", "grian", "mumbo-jumbo", None]
    words = [[0.5, "hi"], [1.2, "there"], [2.4, "oi"], [10.6, "merch"], [30, "outro"]]
    assert speakers.attribute(words, times, labels, "grian") == [
        [0.5, 1.2, "grian", "hi there"], [2.4, 2.4, "mumbo-jumbo", "oi"], [10.6, 10.6, None, "merch"],
        [30, 30, "grian", "outro"]]      # nothing heard near it: the owner's, as without voice data
    assert speakers.airtime(times, labels) == {"grian": 1.5, "mumbo-jumbo": 0.8, "?": 0.8}


def test_a_long_solo_stretch_keeps_its_times():
    import numpy as np
    from hermitstats import speakers
    times = np.array([[t, t + 1.5] for t in range(600)], dtype=float)
    words = [[float(t), "mumbo" if t == 293 else f"w{t}"] for t in range(600)]     # ten minutes, one voice
    runs = speakers.attribute(words, times, ["grian"] * 600, "grian")
    assert max(end - start for start, end, *_ in runs) <= speakers.RUN_SECONDS
    assert " ".join(r[3] for r in runs) == " ".join(w for _, w in words)           # nothing lost or repeated
    segs = [{"start": a, "end": b, "who": who, "text": said} for a, b, who, said in runs]
    chunks = build._chunks(segs, "grian")
    assert all(b[0] - a[0] <= build.CHUNK_SECONDS + 2 * speakers.RUN_SECONDS for a, b in zip(chunks, chunks[1:]))
    (at, who), = build.mention_times(MentionFinder(HERMITS), segs, skip="grian")
    assert who == "mumbo-jumbo" and 293 - speakers.RUN_SECONDS <= at <= 293


def test_runs_are_not_cut_inside_a_note():
    import numpy as np
    from hermitstats import speakers
    none = np.zeros((0, 2))
    words = [[0, "so"], [4, "[GRIAN"], [6, "laughs]"], [7, "anyway"]]
    assert [r[3] for r in speakers.attribute(words, none, [], "grian")] == ["so [GRIAN laughs]", "anyway"]
    never_closed = [[0, "oops ["]] + [[float(t), "word"] for t in range(1, 60)]
    assert len(speakers.attribute(never_closed, none, [], "grian")) > 5


def test_a_name_across_two_runs_is_still_one_mention():
    segs = [{"start": 0, "end": 5, "who": "grian", "text": "over to good times"},
            {"start": 5, "end": 9, "who": "grian", "text": "with scar and an ender"},
            {"start": 10, "end": 12, "who": "grian", "text": "pearl"},
            {"start": 13, "end": 14, "who": None, "text": "grian"}]
    assert build.mention_times(MentionFinder(HERMITS), segs, skip="grian") == [
        [0, "goodtimeswithscar"], [13, "grian", "?"]]


def test_windows_go_to_the_nearest_voiceprint_or_nobody():
    import numpy as np
    from hermitstats import speakers
    a, b, c = np.eye(3)
    prints = {"grian": a, "mumbo-jumbo": b}
    embs = np.stack([a] * 6 + [b] * 6 + [c] * 6)
    labels = speakers.label(embs, prints, "grian")     # smoothing lets a voice run on by a window at most
    assert labels[:5] == ["grian"] * 5 and labels[7:12] == ["mumbo-jumbo"] * 5 and labels[13:] == [None] * 5
    # the densest part of an owner's windows is them, however much a guest talks
    own = np.stack([a] * 30 + [b] * 10 + [c] * 5) + np.random.default_rng(0).normal(0, 0.05, (45, 3))
    assert speakers.voiceprint(own / np.linalg.norm(own, axis=1, keepdims=True)) @ a > 0.99


def test_conversations_count_answers_not_reunions():
    segs = [{"start": 0, "end": 4, "who": "impulsesv", "text": "a b c d"},
            {"start": 5, "end": 6, "who": None, "text": "b"},          # an unknown voice is stepped over
            {"start": 7, "end": 9, "who": "pearlescentmoon", "text": "c"},
            {"start": 10, "end": 12, "who": "impulsesv", "text": "d e"},
            {"start": 13, "end": 14, "who": "mob", "text": "e"},       # not a Hermit
            {"start": 100, "end": 200, "who": "impulsesv", "text": "solo " * 50},   # a monologue later: not talk
            {"start": 600, "end": 601, "who": "pearlescentmoon", "text": "f"}]   # ten minutes on: not an answer
    sw, talk = build.conversations(segs, {"impulsesv", "pearlescentmoon"})
    assert sw == {"impulsesv+pearlescentmoon": 2}
    assert talk == {"impulsesv+pearlescentmoon": [6, 1]}


def test_an_episode_in_a_voice_nobody_has_is_left_unsplit():
    import numpy as np
    from hermitstats import speakers
    rng = np.random.default_rng(1)
    prints = {h: v / np.linalg.norm(v) for h, v in (("etho", rng.normal(size=256)), ("grian", rng.normal(size=256)))}
    near = prints["etho"] + rng.normal(scale=0.02, size=(300, 256))
    dub = rng.normal(size=256) + rng.normal(scale=0.02, size=(300, 256))     # one steady voice, nobody's
    near, dub = (e / np.linalg.norm(e, axis=1, keepdims=True) for e in (near, dub))
    assert not speakers.stranger(near, prints, speakers.label(near, prints, "etho"), "etho")
    assert speakers.stranger(dub, prints, speakers.label(dub, prints, "etho"), "etho")
    interview = np.concatenate([dub[:250], near[:50]])            # a guest from outside, the owner asking
    assert not speakers.stranger(interview, prints, speakers.label(interview, prints, "etho"), "etho")


def test_voiceprints_need_enough_of_someones_own_windows():
    import numpy as np
    from hermitstats import speakers
    a, b = np.eye(2)
    prints = speakers.voiceprints({"grian": [np.tile(a, (150, 1)), np.tile(a, (60, 1))], "etho": [np.tile(b, (199, 1))]})
    assert list(prints) == ["grian"] and prints["grian"] @ a > 0.99       # 199 windows is too few to go on


def test_speaker_edges_no_windows_no_words_no_voiceprints():
    import numpy as np
    from hermitstats import speakers
    none = np.zeros((0, 2))
    assert speakers.label(np.zeros((0, 3)), {"grian": np.eye(3)[0]}, "grian") == []
    assert speakers.label(np.eye(3), {}, "grian") == [None] * 3              # nobody to match: all unknown
    assert speakers.attribute([], none, [], "grian") == []
    # captions but no speech found in the audio: one run, the owner's
    assert speakers.attribute([[1, "hi"], [2, "there"]], none, [], "grian") == [[1, 2, "grian", "hi there"]]
    assert speakers.airtime(none, []) == {}
    # in their own episode a close call goes to the owner
    a, b = np.eye(2)
    mid = (a + b) / np.linalg.norm(a + b)
    assert set(speakers.label(np.tile(mid, (5, 1)), {"grian": a, "etho": b}, "etho")) == {"etho"}
