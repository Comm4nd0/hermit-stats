"""Load hermits.toml: the roster, how to find each season's videos, and where to publish."""

import re
import tomllib
from dataclasses import dataclass, field
from pathlib import Path


STREAM_MIN_S = 60 * 60

# Every key hermits.toml may use: a typo ("only_listd") is an error, not silently ignored.
_TOP_KEYS = {"archive_channels", "side_series", "streams", "deploy", "series", "collection", "hermit"}
_DEPLOY_KEYS = {"target", "url"}
_SERIES_KEYS = {"skip", "playlist", "video_title"}
_COLLECTION_KEYS = {"name", "number", "playlist", "video_title", "skip", "starts", "ends", "series", "teams",
                    "members", "paused"}
_HERMIT_KEYS = {"name", "channel", "aliases", "exclude", "playlists", "short", "only_listed", "respell"}


class ConfigError(ValueError):
    """hermits.toml says something that can't be right."""


def _slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _check(table: dict, allowed: set, where: str) -> None:
    unknown = sorted(set(table) - allowed)
    if unknown:
        raise ConfigError(f"hermits.toml: unknown key{'s' * (len(unknown) > 1)} {', '.join(unknown)} in {where}")


@dataclass
class Collection:
    name: str
    playlist: re.Pattern
    video_title: re.Pattern | None
    skip: re.Pattern | None = None
    starts: str | None = None          # YYYYMMDD; earlier uploads are never in the collection
    ends: str | None = None            # YYYYMMDD; nor are later ones
    series: str = "Hermitcraft"
    teams: dict[str, list[str]] = field(default_factory=dict)   # team name -> member slugs
    members: list[str] = field(default_factory=list)            # slugs; empty = every Hermit not `only_listed`
    side_series: re.Pattern | None = None   # modded / minigame series: never in the collection, whatever the playlist
    streams: re.Pattern | None = None       # a title saying it's a stream, on an hour-plus video: a stream recording

    @property
    def slug(self) -> str:
        return _slug(self.name)

    def wants(self, title: str, upload_date: str | None = None) -> bool:
        if self.skip and self.skip.search(title or "") or self.side(title):
            return False
        if not upload_date:
            return True
        return not (self.starts and upload_date < self.starts) and not (self.ends and upload_date > self.ends)

    def side(self, title: str | None) -> bool:
        return bool(self.side_series and self.side_series.search(title or ""))

    def stream(self, title: str | None, duration: float | None) -> bool:
        """A stream recording, going by its title and length; "StreamCast #3" and stream highlights are episodes.
        Streams on a channel's Live tab are caught by that instead."""
        return bool(self.streams and duration is not None and (duration == 0 or duration >= STREAM_MIN_S)
                    and self.streams.search(title or ""))

    def includes(self, hermit: "Hermit") -> bool:
        """Whether the hermit's channel is searched for this collection's videos."""
        return hermit.slug in self.members if self.members else not hermit.only_listed


@dataclass
class Hermit:
    name: str
    channel: str                       # @handle, bare channel id, or channel URL
    aliases: list[str]
    exclude: list[str] = field(default_factory=list)
    playlists: dict[str, str] = field(default_factory=dict)   # collection name -> playlist URL / id
    short: str = ""
    only_listed: bool = False          # a former Hermit or Life Series player: only in collections naming them
    hermit: bool = True                # played a Hermitcraft season; Life Series-only players are friends of the Hermits
    respell: dict[str, str] = field(default_factory=dict)   # caption spelling -> theirs, in seasons they're in

    @property
    def slug(self) -> str:
        return _slug(self.name)

    @property
    def url(self) -> str:
        c = self.channel.strip()
        if c.startswith("http"):
            return c.rstrip("/")
        if c.startswith("UC") and len(c) == 24:
            return f"https://www.youtube.com/channel/{c}"
        return f"https://www.youtube.com/@{c.lstrip('@')}"


@dataclass
class Config:
    collections: list[Collection]
    hermits: list[Hermit]
    deploy_target: str | None
    site_url: str | None
    archive_channels: list[str] = field(default_factory=list)   # handles whose reuploads stay the hermit's

    def hermit(self, query: str) -> Hermit:
        q = query.lower().lstrip("@")
        for h in self.hermits:
            if q in (h.slug, h.name.lower(), h.channel.lower().lstrip("@")):
                return h
        raise LookupError(query)


def _pattern(c: dict, key: str, defaults: dict) -> str | None:
    """A collection's own pattern, or its series' with {n} filled in from the collection's `number` (a series
    pattern with {n} is only for collections that have one)."""
    if c.get(key):
        return c[key]
    template = defaults.get(key)
    if not template or ("{n}" in template and not c.get("number")):
        return None
    return template.replace("{n}", str(c.get("number", "")))


def load(path: Path) -> Config:
    raw = tomllib.loads(path.read_text())
    _check(raw, _TOP_KEYS, "the top level")
    _check(raw.get("deploy", {}), _DEPLOY_KEYS, "[deploy]")
    series = raw.get("series", {})
    for name, defaults in series.items():
        _check(defaults, _SERIES_KEYS, f"[series.{name}]")
    for c in raw.get("collection", []):
        _check(c, _COLLECTION_KEYS, f"collection {c.get('name', '?')!r}")
    for h in raw.get("hermit", []):
        _check(h, _HERMIT_KEYS, f"hermit {h.get('name', '?')!r}")
    raw["collection"] = [c for c in raw.get("collection", []) if not c.get("paused")]   # kept for later, not searched
    collections = []
    for c in raw["collection"]:
        defaults = series.get(c.get("series", "Hermitcraft"), {})
        playlist, video_title = _pattern(c, "playlist", defaults), _pattern(c, "video_title", defaults)
        skip = c.get("skip") or defaults.get("skip")
        if not playlist:
            raise ConfigError(f"hermits.toml: collection {c['name']!r} needs a `playlist` pattern, or a `number` "
                              f"for its series' pattern")
        collections.append(Collection(
            c["name"], re.compile(playlist, re.I),
            re.compile(video_title, re.I) if video_title else None,
            re.compile(skip, re.I) if skip else None,
            c["starts"].replace("-", "") if c.get("starts") else None,
            c["ends"].replace("-", "") if c.get("ends") else None,
            c.get("series", "Hermitcraft")))
    hermits = [Hermit(h["name"], h["channel"], [a.lower() for a in h.get("aliases", [])],
                      [e.lower() for e in h.get("exclude", [])], h.get("playlists", {}), h.get("short") or h["name"],
                      h.get("only_listed", False), respell={k.lower(): v.lower() for k, v in h.get("respell", {}).items()})
               for h in raw.get("hermit", [])]
    deploy = raw.get("deploy", {})
    cfg = Config(collections, hermits, deploy.get("target"), deploy.get("url"),
                 [a.lower().lstrip("@") for a in raw.get("archive_channels", [])])
    side = re.compile(raw["side_series"], re.I) if raw.get("side_series") else None
    streams = re.compile(raw["streams"], re.I) if raw.get("streams") else None
    for c, rc in zip(collections, raw["collection"]):
        c.side_series = side
        c.streams = streams
        c.teams = {team: [cfg.hermit(m).slug for m in members] for team, members in rc.get("teams", {}).items()}
        c.members = [cfg.hermit(m).slug for m in rc.get("members", [])]
    for h in hermits:
        h.hermit = any(c.series == "Hermitcraft" and c.includes(h) for c in collections)
    return cfg
