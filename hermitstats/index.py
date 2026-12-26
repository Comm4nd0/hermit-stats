"""The search index: for every word and every two-word phrase of a season, the episodes it's said in, how often,
and by whom. The page counts from this, so a search fetches a few small files rather than a season's transcripts
(8-13 MB); only the episodes whose moments it lists are fetched whole.

A season's index is split into shards by a hash of the word or phrase: data/<season>/index/<shard>.json.gz holds
{word or phrase: [own, guests]}, where
  own     [episode, times, episode, times, ...]             said by the episode's owner
  guests  [episode, Hermit, times, ...]  (left out if none) said by another Hermit heard in it
Episodes are positions in videos.json, each written as the difference from the one before; Hermits are positions
in meta.json's list. web/search.js reads it, and tests/fixtures/text.json keeps the two hashes in step.

Unlike the other data there's no plain .json beside the .gz: it would treble the size of the site, and the page can
unpack these itself."""

import gzip
import json
import shutil
from collections import Counter
from pathlib import Path

from . import text

BUCKETS = 256             # shards are a power of two up to this, so whole buckets can be put together
SHARD_BYTES = 150_000     # aim for shards about this big (a third of that once compressed)
FLUSH_ROWS = 400_000      # rows held in memory before they're written to the bucket files


def key_hash(key: str) -> int:
    """32-bit FNV-1a. Keys are plain ASCII: it's what the tokenizer leaves."""
    h = 0x811C9DC5
    for b in key.encode():
        h = ((h ^ b) * 0x01000193) & 0xFFFFFFFF
    return h


class Index:
    """Collects one season's words episode by episode. They go through files on disk, not memory: a long season has
    millions of (phrase, episode) pairs, and the build box has 3 GB."""

    def __init__(self, folder: Path, people: list[str]):
        self.folder, self.tmp = folder, folder / ".tmp"
        self.tmp.mkdir(parents=True)
        self.people = {slug: i for i, slug in enumerate(people)}
        self.buckets, self.rows, self.bytes = [[] for _ in range(BUCKETS)], 0, 0
        self.bucket_of = {}

    def add(self, episode: int, owner: str, chunks: list[list]) -> None:
        """One episode's transcript chunks: [start, text] or [start, text, speaker]. A phrase is counted inside a
        chunk, as the page does when it lists the moments, so the two always agree."""
        said = {}
        for _, words, *who in chunks:
            who = who[0] if who else owner
            if who not in self.people:           # an unknown voice is nobody's
                continue
            toks = text.tokenize(words)
            c = said.setdefault(who, Counter())
            c.update(toks)
            c.update(map(" ".join, zip(toks, toks[1:])))
        for who, counts in said.items():
            speaker = "" if who == owner else self.people[who]
            for key, n in counts.items():
                b = self.bucket_of.get(key)
                if b is None:
                    b = self.bucket_of[key] = key_hash(key) % BUCKETS
                self.buckets[b].append(f"{key}\t{episode}\t{speaker}\t{n}\n")
            self.rows += len(counts)
        if self.rows >= FLUSH_ROWS:
            self._flush()

    def _flush(self) -> None:
        for b, rows in enumerate(self.buckets):
            if rows:
                with open(self.tmp / str(b), "a") as f:
                    self.bytes += f.write("".join(rows))
                rows.clear()
        self.rows = 0
        self.bucket_of.clear()

    def finish(self) -> int:
        """Write the shards. Returns how many there are, which the page needs to find a word's."""
        self._flush()
        shards = 1
        while shards < BUCKETS and self.bytes / 2 / shards > SHARD_BYTES:      # about half of a row is left at the end
            shards *= 2
        for i in range(shards):
            out = {}
            for b in range(i, BUCKETS, shards):
                f = self.tmp / str(b)
                if f.exists():
                    with open(f) as lines:
                        self._read(lines, out)
            for lists in out.values():
                del lists[2:]                        # the last episodes, only needed while reading
                if not lists[1]:
                    lists.pop()
            # mtime 0: the same index gives the same bytes, so a push skips it
            (self.folder / f"{i}.json.gz").write_bytes(
                gzip.compress(json.dumps(out, separators=(",", ":")).encode(), 6, mtime=0))
        shutil.rmtree(self.tmp)
        return shards

    @staticmethod
    def _read(lines, out: dict) -> None:
        for line in lines:
            key, episode, speaker, n = line.split("\t")
            e = int(episode)
            x = out.get(key)
            if x is None:
                x = out[key] = [[], [], 0, 0]
            if speaker:
                x[1] += (e - x[3], int(speaker), int(n))
                x[3] = e
            else:
                x[0] += (e - x[2], int(n))
                x[2] = e
