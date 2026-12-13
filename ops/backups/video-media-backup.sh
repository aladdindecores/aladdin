#!/usr/bin/env bash
# Video step of the daily backup: runs after r2-media-backup.sh in the same job. A video is not in
# media_storage_locations and its original is deleted after transcoding, so the published HLS files are the only
# copy. This gives every file of every video that is not deleted its own encrypted copy in the backup bucket.
# Same switch, source bucket and READ-ONLY token as the R2 originals (R2_MEDIA_BACKUP, R2_SOURCE_*), and the same
# 90-day generations: a video a user deletes is gone from the backup within about 90 days.
# The list of videos is the snapshot's own (read from its dump). A published file never changes under its key
# (video/<id>/<revision>/..., and video/<id>/original), so a copy is named by the hash of that key and is read
# from the source once per generation.
#
#   BACKUP_STATE_DIR, AGE_RECIPIENTS, BACKUP_* and R2_SOURCE_* as for r2-media-backup.sh
#
# Writes (each object once, never replacing anything):
#   media/<label>/r2/<YYYYMM>/video/<sha256 of the source key>.age   x-amz-meta-sha256 / size = the plain file
#   <each prefix of the snapshot>/<snapshot>.videomedia.tsv.age      every file of the snapshot's videos -> its copy
#   <each prefix of the snapshot>/<snapshot>.videomedia.json         counts: complete true/false (no names)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; . "$HERE/lib.sh"
check_target
require_production_go
if [ "${R2_MEDIA_BACKUP:-0}" != 1 ]; then
  require_media_not_needed video R2_MEDIA_BACKUP
  log "video backup is off (R2_MEDIA_BACKUP is not 1) and the snapshot requires none: nothing to do"; exit 0
fi
require_env BACKUP_STATE_DIR AGE_RECIPIENTS R2_SOURCE_ENDPOINT R2_SOURCE_BUCKET R2_SOURCE_ACCESS_KEY_ID R2_SOURCE_SECRET_ACCESS_KEY
[ "$R2_SOURCE_BUCKET" != "$BACKUP_BUCKET" ] || die "the media bucket and the backup bucket must be different buckets"
[ "$R2_SOURCE_ACCESS_KEY_ID" != "$AWS_ACCESS_KEY_ID" ] || [ "$BACKUP_LABEL" = local-test ] || die "the media source and the backup bucket must use different credentials"
case "$BACKUP_LABEL" in
  production|acceptance) case "$R2_SOURCE_ENDPOINT" in https://[0-9a-f]*.r2.cloudflarestorage.com) ;; *) die "the media source must be R2";; esac;;
  *) case "$R2_SOURCE_ENDPOINT" in http://127.0.0.1:*) ;; *) die "local-test only reads a local S3 endpoint";; esac;;
esac
[ -s "$BACKUP_STATE_DIR/db.env" ] || die "run db-backup.sh first: no snapshot in $BACKUP_STATE_DIR"
# shellcheck disable=SC1091
. "$BACKUP_STATE_DIR/db.env"
if [ "${SKIPPED:-0}" = 1 ]; then log "no new snapshot today: nothing to do"; exit 0; fi
[ -f "$BACKUP_STATE_DIR/videos.tsv" ] || die "the snapshot's video list is missing"
umask 077
GEN="$(r2_generation)"; P="media/$BACKUP_LABEL/r2/$GEN/video"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/playlists"
src() { AWS_ACCESS_KEY_ID="$R2_SOURCE_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$R2_SOURCE_SECRET_ACCESS_KEY" aws --endpoint-url "$R2_SOURCE_ENDPOINT" "$@"; }
s3 s3api list-objects-v2 --bucket "$BACKUP_BUCKET" --prefix "$P/" --query 'Contents[].Key' --output text \
  | tr '\t' '\n' | grep -v '^None$' | sort > "$WORK/have.txt" || true

# Retries only what may pass on a second try; the error text is never logged (it names a video).
read_source() {  # $1 = key, $2 = output file; on failure sets CLS
  local tries=0
  while :; do
    if src s3api get-object --bucket "$R2_SOURCE_BUCKET" --key "$1" "$2" >/dev/null 2> "$WORK/err"; then CLS=""; return 0; fi
    CLS="$(classify_s3_error "$WORK/err")"; tries=$((tries+1))
    { [ "$CLS" = transient ] || [ "$CLS" = other ]; } && [ "$tries" -lt 3 ] && { sleep "${R2_READ_RETRY_SLEEP:-2}"; continue; }
    return 1
  done
}

COPIED=0; BYTES=0; FAILED=0; FAIL_CLASSES=""; : > "$WORK/inventory.tsv"
while IFS=$'\t' read -r vid state revision _ _ _; do
  [ -n "$vid" ] || continue
  [[ "$vid" =~ ^[0-9a-f-]{36}$ ]] || die "unexpected video id in the snapshot's list"
  if ! src s3api list-objects-v2 --bucket "$R2_SOURCE_BUCKET" --prefix "video/$vid/" --output json > "$WORK/list.json" 2> "$WORK/err"; then
    cls="$(classify_s3_error "$WORK/err")"; FAILED=$((FAILED+1)); FAIL_CLASSES="$FAIL_CLASSES $cls"; log "could not list one video's files: $cls"; continue
  fi
  # The original (whenever it exists) and, for a ready video, the files of its published revision.
  python3 -c '
import json, sys
text = open(sys.argv[1]).read().strip()
vid, state, revision = sys.argv[2:5]
for o in (json.loads(text).get("Contents") or []) if text and text != "null" else []:
    key = o["Key"]
    if key == f"video/{vid}/original" or (state == "ready" and key.startswith(f"video/{vid}/{revision}/")):
        print(key + "\t" + str(o["Size"]))' "$WORK/list.json" "$vid" "$state" "$revision" | tr -d '\r' > "$WORK/files.tsv"
  while IFS=$'\t' read -r key size; do
    [ -n "$key" ] || continue
    kh="$(printf '%s' "$key" | sha256sum | cut -d' ' -f1)"; ck="$P/$kh.age"; sha="-"; st=MISSING; rm -f "$WORK/f" "$WORK/f.age"
    if grep -qxF "$ck" "$WORK/have.txt"; then
      meta="$(s3 s3api head-object --bucket "$BACKUP_BUCKET" --key "$ck" --query '[Metadata.size,Metadata.sha256]' --output text 2>/dev/null | tr -d '\r' || true)"
      if [ "${meta%%$'\t'*}" = "$size" ]; then sha="${meta#*$'\t'}"; st=ok
      else FAILED=$((FAILED+1)); log "a video file no longer has the size of its stored copy (${kh:0:12})"; fi
    elif read_source "$key" "$WORK/f"; then
      if [ "$(wc -c < "$WORK/f" | tr -d ' ')" != "$size" ]; then FAILED=$((FAILED+1)); log "a video file changed size while being read (${kh:0:12})"
      else
        sha="$(sha256 "$WORK/f")"
        age_encrypt "$WORK/f" "$WORK/f.age"
        put_once "$WORK/f.age" "$ck" application/octet-stream --metadata "sha256=$sha,size=$size"
        echo "$ck" >> "$WORK/have.txt"; COPIED=$((COPIED+1)); BYTES=$((BYTES+size)); st=ok
      fi
    else
      FAILED=$((FAILED+1)); FAIL_CLASSES="$FAIL_CLASSES $CLS"; log "could not read a video file (${kh:0:12}): $CLS"
    fi
    # Playlists are read every run: they name the segments the check below requires.
    if [ "$st" = ok ]; then
      case "$key" in */index.m3u8)
        if [ -f "$WORK/f" ]; then cp "$WORK/f" "$WORK/playlists/$kh"
        elif ! read_source "$key" "$WORK/playlists/$kh"; then FAILED=$((FAILED+1)); FAIL_CLASSES="$FAIL_CLASSES $CLS"; fi;;
      esac
    fi
    printf '%s\tvideo\t%s\t%s\t%s\t%s\n' "$sha" "$key" "$size" "$ck" "$st" >> "$WORK/inventory.tsv"
  done < "$WORK/files.tsv"
done < "$BACKUP_STATE_DIR/videos.tsv"

# A required file that is not in the source at all never reaches the loop: add it as MISSING.
python3 "$HERE/video-files.py" check "$BACKUP_STATE_DIR/videos.tsv" "$WORK/inventory.tsv" "$WORK/playlists" | tr -d '\r' > "$WORK/missing.tsv"
while IFS=$'\t' read -r vid file _; do
  [ -n "$vid" ] || continue
  grep -qF "video/$vid/" <(awk -F'\t' -v f="/$file" '$6 != "ok" && index($3, f)' "$WORK/inventory.tsv") && continue
  printf -- '-\tvideo\tvideo/%s/%s\t-\t-\tMISSING\n' "$vid" "$file" >> "$WORK/inventory.tsv"
done < "$WORK/missing.tsv"

VIDEOS="$(awk -F'\t' '$2 == "ready" || $2 == "processing"' "$BACKUP_STATE_DIR/videos.tsv" | wc -l | tr -d ' ')"
TOTAL="$(wc -l < "$WORK/inventory.tsv" | tr -d ' ')"
MISSING="$(awk -F'\t' '$6 != "ok"' "$WORK/inventory.tsv" | wc -l | tr -d ' ')"
COMPLETE=true; [ "$MISSING" -eq 0 ] && [ "$FAILED" -eq 0 ] || COMPLETE=false
cat > "$WORK/videomedia.json" <<JSON
{"snapshot":"$NAME","label":"$BACKUP_LABEL","videos":$VIDEOS,"objects":$TOTAL,"backed_up":$((TOTAL-MISSING)),"missing":$MISSING,"copy_failures":$FAILED,
 "complete":$COMPLETE,"r2_media_records_not_covered":0,"inventory_sha256":"$(sha256 "$WORK/inventory.tsv")"}
JSON
age_encrypt "$WORK/inventory.tsv" "$WORK/inventory.tsv.age"
# Inventories first, records last (see media-backup.sh): an interrupted run is superseded by the next one.
for prefix in $PREFIXES; do put_once "$WORK/inventory.tsv.age" "$prefix/$NAME.videomedia.tsv.age" application/octet-stream; done
for prefix in $PREFIXES; do put_once "$WORK/videomedia.json" "$prefix/$NAME.videomedia.json" application/json; done
if [ "$FAILED" -gt 0 ]; then
  for c in not_found access_denied transient other; do
    n="$(printf '%s\n' $FAIL_CLASSES | grep -cx "$c" || true)"; [ "$n" = 0 ] || log "video read failures: $n $c"
  done
fi
log "video media: $VIDEOS videos, $TOTAL files, $((TOTAL-MISSING)) backed up, $MISSING missing; $COPIED new copied ($BYTES bytes), $FAILED failed"
[ "$COMPLETE" = true ] || die "the video backup of $NAME is incomplete (marked so in its .videomedia.json); the next scheduled run takes a new snapshot"
