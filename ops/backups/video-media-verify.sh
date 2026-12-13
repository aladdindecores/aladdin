#!/usr/bin/env bash
# Proves one snapshot's VIDEO backup against the restore test's restored database. Touches no hosted project and
# writes nothing to the bucket. It fails on any difference:
#   1. the videomedia record is valid and complete, and the decrypted inventory is the one it hashes;
#   2. every video the restored database still holds has all its required files in the inventory (video-files.py,
#      segments as the backed-up playlists name them), and the inventory holds no other video's files;
#   3. every file has a stored copy with the recorded size and sha256;
#   4. a random sample (MEDIA_SAMPLE, default 20) plus the largest file decrypts to its recorded sha256 and size.
# A snapshot that required no video and has no record passes (snapshots taken before videos were covered).
# Older than the R2 guarantee window: database-only, expired copies are counted and reported, not failed.
#
#   BACKUP_LABEL=... BACKUP_BUCKET=... R2_ENDPOINT=... AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...
#   KEY=db/<label>/.../<snapshot>.tar.age  AGE_IDENTITY_FILE=<private key file>  OUT=<report folder>
#   MEDIA_DB_CONTAINER=<docker container of the restored database> | MEDIA_DB_URL=postgresql://...
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; . "$HERE/lib.sh"
check_target
require_env KEY AGE_IDENTITY_FILE OUT
[ -n "${MEDIA_DB_CONTAINER:-}${MEDIA_DB_URL:-}" ] || die "set MEDIA_DB_CONTAINER or MEDIA_DB_URL"
case "$KEY" in db/"$BACKUP_LABEL"/*.tar.age) ;; *) die "KEY must be a $BACKUP_LABEL .tar.age snapshot";; esac
umask 077
mkdir -p "$OUT"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
mkdir -p "$W/playlists"
s3 s3api get-object --bucket "$BACKUP_BUCKET" --key "${KEY%.tar.age}.json" "$W/snap.json" >/dev/null 2>&1 || die "the snapshot manifest cannot be read"
TAKEN="$(sed -n 's/.*"taken_utc":"\([^"]*\)".*/\1/p' "$W/snap.json" | head -1)"
[ -n "$TAKEN" ] || die "the snapshot manifest has no taken_utc"
REQUIRED="$(sed -n 's/.*"r2_required_videos":\([0-9]*\).*/\1/p' "$W/snap.json" | head -1)"
OUTSIDE=0; outside_media_guarantee r2 "$TAKEN" && OUTSIDE=1
prefix="${KEY%/*}"; name="$(basename "$KEY" .tar.age)"
fails=(); summary=""
finish() {
  printf '%s\n' "$summary" > "$OUT/media-summary.txt"
  if [ "${#fails[@]}" -gt 0 ]; then printf '%s\n' "${fails[@]}" > "$OUT/media-fails.txt"; else : > "$OUT/media-fails.txt"; fi
  [ "${#fails[@]}" -eq 0 ]
  exit $?
}
dbq() {
  if [ -n "${MEDIA_DB_CONTAINER:-}" ]; then
    docker exec -i "$MEDIA_DB_CONTAINER" psql -U postgres -d postgres -X -q -At -F $'\t' -v ON_ERROR_STOP=1
  else
    psql "$MEDIA_DB_URL" -X -q -At -F $'\t' -v ON_ERROR_STOP=1
  fi
}
if [ "${REQUIRED:-0}" = 0 ] && ! s3 s3api head-object --bucket "$BACKUP_BUCKET" --key "$prefix/$name.videomedia.json" >/dev/null 2>&1; then
  summary="[video] the snapshot requires no video"; finish
fi

# 1. The record and the inventory.
found="$(media_findings "$prefix" "$name" videomedia)"
while IFS= read -r line; do case "$line" in "P "*) fails+=("${line#P }");; esac; done <<< "$found"
if [ "${#fails[@]}" -gt 0 ]; then summary="NO VALID VIDEO RECORD for this snapshot"; finish; fi
s3 s3api get-object --bucket "$BACKUP_BUCKET" --key "$prefix/$name.videomedia.json" "$W/media.json" >/dev/null
s3 s3api get-object --bucket "$BACKUP_BUCKET" --key "$prefix/$name.videomedia.tsv.age" "$W/inv.age" >/dev/null
if ! age -d -i "$AGE_IDENTITY_FILE" "$W/inv.age" > "$W/inv.tsv" 2>/dev/null; then
  fails+=("the video inventory cannot be decrypted with this key"); summary="inventory cannot be decrypted"; finish
fi
field() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$W/media.json" "$1" | tr -d '\r'; }
[ "$(sha256 "$W/inv.tsv")" = "$(field inventory_sha256)" ] || fails+=("the decrypted video inventory is not the one its record hashes")
FILES="$(wc -l < "$W/inv.tsv" | tr -d ' ')"
[ "$FILES" = "$(field objects)" ] || fails+=("the video inventory has $FILES entries but its record says otherwise")

# 3. Every copy exists with the recorded size and sha256 (checked before 2: playlists are read from the copies).
GONE=0; BADMETA=0; EXPIRED=0; : > "$W/present.tsv"
while IFS=$'\t' read -r sha _ key size k state; do
  [ "$state" = ok ] || continue
  meta="$(s3 s3api head-object --bucket "$BACKUP_BUCKET" --key "$k" --query '[Metadata.size,Metadata.sha256]' --output text 2>/dev/null | tr -d '\r' || true)"
  if [ -z "$meta" ]; then if [ "$OUTSIDE" = 1 ]; then EXPIRED=$((EXPIRED+1)); else GONE=$((GONE+1)); fi; continue; fi
  if [ "${meta%%$'\t'*}" != "$size" ] || [ "${meta#*$'\t'}" != "$sha" ]; then BADMETA=$((BADMETA+1)); fi
  printf '%s\t%s\t%s\n' "$sha" "$size" "$k" >> "$W/present.tsv"
  case "$key" in */index.m3u8)
    kh="$(printf '%s' "$key" | sha256sum | cut -d' ' -f1)"
    s3 s3api get-object --bucket "$BACKUP_BUCKET" --key "$k" "$W/p.age" >/dev/null 2>&1 \
      && age -d -i "$AGE_IDENTITY_FILE" "$W/p.age" > "$W/playlists/$kh" 2>/dev/null || rm -f "$W/playlists/$kh";;
  esac
done < "$W/inv.tsv"
[ "$GONE" -eq 0 ] || fails+=("$GONE video files have no stored copy in the backup bucket")
[ "$BADMETA" -eq 0 ] || fails+=("$BADMETA stored copies do not carry the recorded size and sha256")

# 2. The inventory against the restored database.
dbq < "$HERE/video-required.sql" | tr -d '\r' > "$W/videos.tsv"
if [ "$OUTSIDE" = 1 ]; then PL=(); else PL=("$W/playlists"); fi
lack="$(python3 "$HERE/video-files.py" check "$W/videos.tsv" "$W/inv.tsv" "${PL[@]}" | tr -d '\r' | wc -l | tr -d ' ')"
[ "$lack" = 0 ] || fails+=("$lack required video files are not in the inventory")
extra="$(awk -F'\t' 'FILENAME==ARGV[1] {have[$1]=1; next} {split($3, p, "/"); if (!(p[2] in have)) n++} END {print n+0}' "$W/videos.tsv" "$W/inv.tsv")"
[ "$extra" = 0 ] || fails+=("$extra inventory entries belong to no video in the restored database")
VIDEOS="$(awk -F'\t' '$2 == "ready" || $2 == "processing"' "$W/videos.tsv" | wc -l | tr -d ' ')"
[ "$VIDEOS" = "${REQUIRED:-0}" ] || fails+=("the restored database requires $VIDEOS videos but the snapshot manifest says ${REQUIRED:-0}")

# 4. Decrypt a sample.
{ shuf -n "${MEDIA_SAMPLE:-20}" "$W/present.tsv" || true; awk -F'\t' '$2+0 > m {m=$2+0; l=$0} END {if (l != "") print l}' "$W/present.tsv"; } | sort -u > "$W/sample.tsv"
N=0; BAD=0
while IFS=$'\t' read -r sha size k; do
  [ -n "$k" ] || continue; N=$((N+1))
  if s3 s3api get-object --bucket "$BACKUP_BUCKET" --key "$k" "$W/m.age" >/dev/null 2>&1 \
     && age -d -i "$AGE_IDENTITY_FILE" -o "$W/m" "$W/m.age" 2>/dev/null \
     && [ "$(sha256 "$W/m")" = "$sha" ] && [ "$(wc -c < "$W/m" | tr -d ' ')" = "$size" ]; then :; else BAD=$((BAD+1)); fi
  rm -f "$W/m" "$W/m.age"
done < "$W/sample.tsv"
[ "$BAD" -eq 0 ] || fails+=("$BAD of $N sampled video files did not restore exactly")

if [ "${#fails[@]}" -eq 0 ]; then
  if [ "$OUTSIDE" = 1 ]; then
    summary="[video] DATABASE-ONLY restore (snapshot older than the $(media_guarantee_days r2)-day window): $VIDEOS videos, $FILES files listed; $EXPIRED copies already expired (expected); $((N-BAD)) of $N sampled files restored with the recorded sha256 and size"
  else
    summary="[video] $VIDEOS videos, $FILES files: every required file is listed and stored; $((N-BAD)) of $N sampled files restored with the recorded sha256 and size"
  fi
else
  summary="VIDEO CHECK FAILED ($FILES files; $((N-BAD)) of $N sampled restored exactly)"
fi
finish
