import json
import re
from pathlib import Path

import pytest

from hermitstats import build, config, text
from hermitstats.config import Collection, Hermit
from hermitstats.mentions import MentionFinder

# The page counts search hits itself: tests/js/text.test.js holds web/text.js to the same cases.
CASES = json.loads((Path(__file__).parent / "fixtures" / "text.json").read_text())

HERMITS = [
    Hermit("PearlescentMoon", "@PearlescentMoon", ["pearl", "pearlescent moon"], ["ender pearl", "ender pearls"]),
    Hermit("Mumbo Jumbo", "@ThatMumboJumbo", ["mumbo", "mumbo jumbo"]),
    Hermit("Grian", "@Grian", ["grian"]),
]


def find(s, skip=None):
    return MentionFinder(HERMITS).count(text.tokenize(s), skip=skip)


def test_longest_alias_counts_once():
    assert find("Mumbo Jumbo built a thing, then mumbo left") == {"mumbo-jumbo": 2}


def test_exclude_phrases_block_alias():
    assert find("throw an ender pearl to Pearl") == {"pearlescentmoon": 1}
    assert find("two ender pearls") == {}


def test_speaker_is_not_counted():
    assert find("I'm Grian and this is Mumbo", skip="grian") == {"mumbo-jumbo": 1}


def test_word_boundaries():
    assert find("pearly whites and grianite") == {}


def test_caption_heat_artifact_becomes_music():
    t = text.clean("Heat. Heat. hello everyone, the heat is on")
    assert "[Music]" in t and "the heat is on" in t
    assert text.music_cues(t) == 1


def test_phrase_counting_and_ngrams():
    toks = text.tokenize("Oh no. Oh no, oh NO!")
    assert text.ngram_index(toks)[("oh", "no")] == 3


def test_the_page_and_the_build_agree_on_words_and_phrases():
    for said, want in CASES["tokenize"]:
        assert text.tokenize(said) == want
    for said, phrase, want in CASES["phrases"]:
        assert text.ngram_index(text.tokenize(said), 3)[text.phrase_tokens(phrase)] == want, (said, phrase)
    for phrase, want in CASES["noise"]:
        assert build.is_noise(phrase) is want, phrase


def test_mattr_is_length_fair():
    rich = [f"w{i}" for i in range(600)]
    assert text.mattr(rich) == 1.0
    assert text.mattr(["a", "b"] * 300) < 0.01


def test_episode_number():
    assert build.episode_number("Hermitcraft 11: Episode 12 - Fresh Start") == 12
    assert build.episode_number("THE CONCRETE KING! - HermitCraft S11 Ep28") == 28
    assert build.episode_number("Sponge Strike Squad! #DO3Podcast - Hermitcraft 11: #3") == 3
    assert build.episode_number("Base tour") is None


def test_collection_filters():
    c = Collection("Season 11", re.compile(r"x"), None, re.compile(r"stream", re.I), "20251101")
    assert c.wants("Hermitcraft 11 Ep 3", "20251201")
    assert not c.wants("Hermitcraft 11 Streams")
    assert not c.wants("Hermitcraft #11", "20150226")


def test_respeller_fixes_the_name_and_leaves_longer_words_and_kept_phrases():
    fix = text.respeller({"martin": "martyn", "martins": "martyns"}, ["martin luther", "ender pearl"])
    assert fix("hey martin, Martin's base and martins") == "hey martyn, Martyn's base and martyns"
    assert fix("martin luther king and shawnvmartin") == "martin luther king and shawnvmartin"
    assert text.respeller({})("martin") == "martin"


def test_only_listed_channels_only_join_collections_that_name_them():
    martyn = Hermit("InTheLittleWood", "@martyn", ["martyn"], only_listed=True)
    season = Collection("Season 11", re.compile(r"x"), None)
    life = Collection("Nice Life", re.compile(r"x"), None, members=["grian", "inthelittlewood"])
    assert season.includes(HERMITS[2]) and not season.includes(martyn)
    assert life.includes(martyn) and life.includes(HERMITS[2]) and not life.includes(HERMITS[1])


# ---------------------------------------------------------------- hermits.toml

TOML = """
[series.Hermitcraft]
playlist = 'hermitcraft\\s*(season\\s*)?({n})\\b'
video_title = 'hermitcraft\\s*(season\\s*)?({n})\\b'
skip = 'stream'

[[collection]]
name = "Season 9"
number = '9|ix'

[[collection]]
name = "Season 11"
playlist = 'eleven'
skip = 'shorts'

[[hermit]]
name = "Grian"
channel = "@Grian"
aliases = ["grian"]
"""


def _load(tmp_path, toml):
    path = tmp_path / "hermits.toml"
    path.write_text(toml)
    return config.load(path)


def test_a_series_gives_its_collections_their_patterns_and_skip(tmp_path):
    s9, s11 = _load(tmp_path, TOML).collections
    assert s9.playlist.search("Hermitcraft Season IX") and not s9.playlist.search("Hermitcraft Season 10")
    assert s9.video_title.pattern == s9.playlist.pattern and s9.skip.pattern == "stream"
    # a collection's own patterns win; what it doesn't set still comes from the series
    assert s11.playlist.pattern == "eleven" and s11.skip.pattern == "shorts"
    assert s11.video_title is None      # the series' needs a number, and this one has its own playlist pattern


def test_a_misspelt_key_is_an_error_not_ignored(tmp_path):
    with pytest.raises(config.ConfigError, match="only_listd in hermit 'Grian'"):
        _load(tmp_path, TOML + "only_listd = true\n")
    with pytest.raises(config.ConfigError, match="unknown key"):
        _load(tmp_path, "sidee_series = 'x'\n" + TOML)


def test_a_collection_needs_a_playlist_pattern_or_a_number(tmp_path):
    with pytest.raises(config.ConfigError, match="Season 8"):
        _load(tmp_path, TOML.replace("[[hermit]]", '[[collection]]\nname = "Season 8"\n\n[[hermit]]'))


def test_the_real_config_loads():
    cfg = config.load(Path(__file__).parent.parent / "hermits.toml")
    assert cfg.collections and cfg.hermits
    assert all(c.skip for c in cfg.collections)
