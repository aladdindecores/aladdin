#!/usr/bin/env python3
"""What a video backup must hold, in ONE place for the backup and the restore test.

  python3 video-files.py check <videos.tsv> <inventory.tsv> [<playlist dir>]

videos.tsv: id, state, revision, renditions, has_poster, size_bytes (tab separated, "-" for none) of every video
that is not deleted and not still uploading (snapshot-objects.py from the dump, video-required.sql from a database).
inventory.tsv: sha256, "video", source key, size, copy key, ok|MISSING.
playlist dir: each rendition's index.m3u8, named by the sha256 of its source key; without it the segments a
playlist names are not checked.

Prints one "<video id>\\t<file>\\t<size>" line per REQUIRED file that the inventory does not hold as "ok":
  ready       master.m3u8, poster.jpg (when it has one), and per rendition index.m3u8, init.mp4 and every
              segment the playlist names. The original is deleted after a verified transcode, so it is optional.
  processing  the original, at the size the database recorded: it is the only copy.
  failed      nothing is required (the original is copied when it exists).
"""
import hashlib
import pathlib
import re
import sys

SEGMENT = re.compile(r"seg_\d{5}\.m4s")


def missing(videos, inventory, playlists=None):
    ok = {}
    for line in inventory:
        _, _, key, size, _, state = line.rstrip("\n").split("\t")
        if state == "ok":
            ok[key] = size
    out = []
    for line in videos:
        vid, state, revision, renditions, has_poster, size = line.rstrip("\n").split("\t")
        if state == "processing":
            key = f"video/{vid}/original"
            if key not in ok or (size != "-" and ok[key] != size):
                out.append((vid, "original", size))
            continue
        if state != "ready":
            continue
        prefix = f"video/{vid}/{revision}/"
        wanted = ["master.m3u8"] + (["poster.jpg"] if has_poster == "t" else [])
        names = [n for n in renditions.split(",") if n and n != "-"]
        if revision == "-" or not names:
            out.append((vid, "renditions", "-"))
            continue
        for name in names:
            index = f"{name}/index.m3u8"
            wanted += [index, f"{name}/init.mp4"]
            if playlists is None or prefix + index not in ok:
                continue
            path = pathlib.Path(playlists) / hashlib.sha256((prefix + index).encode()).hexdigest()
            text = path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""
            segments = [u.strip() for u in text.splitlines() if u.strip() and not u.startswith("#")]
            if not segments or not all(SEGMENT.fullmatch(u) for u in segments):
                out.append((vid, index + " (unreadable playlist)", "-"))
                continue
            wanted += [f"{name}/{u}" for u in segments]
        out += [(vid, f, "-") for f in wanted if prefix + f not in ok]
    return out


def main(argv):
    if len(argv) < 4 or argv[1] != "check":
        sys.exit("usage: video-files.py check <videos.tsv> <inventory.tsv> [<playlist dir>]")
    with open(argv[2], encoding="utf-8") as v, open(argv[3], encoding="utf-8") as i:
        for row in missing(v, i, argv[4] if len(argv) > 4 else None):
            print("\t".join(row))


if __name__ == "__main__":
    main(sys.argv)
