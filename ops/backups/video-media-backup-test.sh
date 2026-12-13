#!/usr/bin/env bash
# Offline test of the video backup, its coverage rule and its verifier. The same folder-per-bucket `aws` stand-in as
# site-media-backup-test.sh, and a `psql` stand-in that answers the verifier with the "restored database" rows.
# Proves: the dump reader keeps only videos that must be covered; a ready video's every file and a processing
# video's original are copied once, encrypted; any missing required file makes the snapshot incomplete; a snapshot
# with videos is not covered without its record while an older one still is; the verifier passes a good backup and
# fails a lost copy or a video the inventory does not hold.
#   bash ops/backups/video-media-backup-test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/s3"
cat > "$T/bin/aws" <<'PY'
#!/usr/bin/env python3
import hashlib, json, os, shutil, sys
root = os.environ["FAKE_S3"]
a = sys.argv[1:]
if a[:1] == ["--endpoint-url"]: a = a[2:]
assert a[0] == "s3api", a
op, opts, pos, i = a[1], {}, [], 2
while i < len(a):
    if a[i].startswith("--"): opts[a[i][2:]] = a[i + 1] if i + 1 < len(a) and not a[i + 1].startswith("--") else ""; i += 2 if opts[a[i][2:]] != "" or a[i] in ("--if-none-match",) else 1
    else: pos.append(a[i]); i += 1
b, k = opts.get("bucket"), opts.get("key")
def path(bucket, key): return os.path.join(root, bucket, key)
def meta_path(bucket, key): return os.path.join(root, ".meta", bucket, hashlib.sha256(key.encode()).hexdigest())
denied = [x for x in os.environ.get("FAKE_DENY", "").split(",") if x]
if op == "list-objects-v2":
    prefix, out = opts.get("prefix", ""), []
    base = os.path.join(root, b)
    for d, _, files in os.walk(base):
        for f in files:
            key = os.path.relpath(os.path.join(d, f), base).replace(os.sep, "/")
            if key.startswith(prefix): out.append({"Key": key, "Size": os.path.getsize(os.path.join(d, f))})
    out.sort(key=lambda o: o["Key"])
    if opts.get("output") == "text": print("\t".join(o["Key"] for o in out) or "None")
    else: print(json.dumps({"Contents": out} if out else {}))
elif op == "get-object":
    if any(d in k for d in denied): sys.stderr.write("An error occurred (AccessDenied) when calling the GetObject operation: Access Denied\n"); sys.exit(1)
    if not os.path.exists(path(b, k)): sys.stderr.write("An error occurred (NoSuchKey) when calling the GetObject operation: The specified key does not exist.\n"); sys.exit(1)
    shutil.copy(path(b, k), pos[0]); print("{}")
elif op == "head-object":
    if not os.path.exists(path(b, k)): sys.stderr.write("An error occurred (404) when calling the HeadObject operation: Not Found\n"); sys.exit(1)
    m = json.load(open(meta_path(b, k))) if os.path.exists(meta_path(b, k)) else {}
    q = opts.get("query", "")
    if q == "ContentLength": print(os.path.getsize(path(b, k)))
    elif "--query" in a: print(str(m.get("size", "None")) + "\t" + str(m.get("sha256", "None")))
elif op == "put-object":
    if os.path.exists(path(b, k)): sys.stderr.write("An error occurred (PreconditionFailed) when calling the PutObject operation\n"); sys.exit(1)
    os.makedirs(os.path.dirname(path(b, k)), exist_ok=True); shutil.copy(opts["body"], path(b, k))
    if "metadata" in opts:
        os.makedirs(os.path.dirname(meta_path(b, k)), exist_ok=True)
        json.dump(dict(p.split("=", 1) for p in opts["metadata"].split(",")), open(meta_path(b, k), "w"))
    print("{}")
else:
    sys.stderr.write("unsupported " + op + "\n"); sys.exit(2)
PY
chmod +x "$T/bin/aws"
export PATH="$T/bin:$PATH" FAKE_S3="$T/s3" LC_ALL=C AWS_DEFAULT_REGION=auto AWS_PAGER=""
pass=0; fail=0
ok() { if [ "$1" -eq 0 ]; then pass=$((pass+1)); echo "PASS  $2"; else fail=$((fail+1)); echo "FAIL  $2"; fi; }
cat > "$T/bin/psql" <<'SH'
#!/usr/bin/env bash
cat >/dev/null
cat "$FAKE_ROWS"
SH
chmod +x "$T/bin/psql"
age-keygen -o "$T/owner.key" 2>/dev/null; AGE_RECIPIENTS="$(age-keygen -y "$T/owner.key")"; export AGE_RECIPIENTS
export BACKUP_LABEL=local-test BACKUP_BUCKET=bk R2_ENDPOINT=http://127.0.0.1:8333 AWS_ACCESS_KEY_ID=write AWS_SECRET_ACCESS_KEY=w
export R2_MEDIA_BACKUP=1 R2_SOURCE_ENDPOINT=http://127.0.0.1:8333 R2_SOURCE_BUCKET=media-src R2_SOURCE_ACCESS_KEY_ID=read R2_SOURCE_SECRET_ACCESS_KEY=r R2_READ_RETRY_SLEEP=0
export MEDIA_DB_URL=postgresql://stand-in/db FAKE_ROWS="$T/videos.tsv"
V1=11111111-1111-1111-1111-111111111111 V2=22222222-2222-2222-2222-222222222222 V3=33333333-3333-3333-3333-333333333333
REV=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa
S="$T/s3/media-src/video"
mkdir -p "$S/$V1/$REV/360p" "$S/$V1/$REV/720p" "$S/$V2" "$T/s3/bk" "$T/state"

# 1. The dump reader.
printf 'COPY public.media_videos (id, state, revision, renditions, has_poster, size_bytes) FROM stdin;\n' > "$T/data.sql"
printf '%s\tready\t%s\t{360p,720p}\tt\t5000\n' "$V1" "$REV" >> "$T/data.sql"
printf '%s\tprocessing\t\\N\t{}\tf\t3000\n' "$V2" >> "$T/data.sql"
printf '%s\tdeleted\t%s\t{360p}\tt\t10\n' "$V3" "$REV" >> "$T/data.sql"
printf '44444444-4444-4444-4444-444444444444\tuploading\t\\N\t{}\tf\t\\N\n\\.\nCOPY storage.objects (id, bucket_id, name, metadata) FROM stdin;\n\\.\n' >> "$T/data.sql"
python3 "$HERE/snapshot-objects.py" "$T/data.sql" "$T/o.tsv" "$T/r.tsv" "$T/e.json" "$T/videos.tsv" >/dev/null
[ "$(cut -f1,2 "$T/videos.tsv" | tr '\t\n' '  ')" = "$V1 ready $V2 processing " ]; ok $? "the dump reader keeps ready and processing videos, not deleted or uploading ones"

# A published video (two renditions, a poster) and one still waiting for the transcode.
pl() { printf '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:6,\nseg_00000.m4s\n#EXTINF:2,\nseg_00001.m4s\n' > "$1/index.m3u8"; }
for r in 360p 720p; do d="$S/$V1/$REV/$r"; pl "$d"; for f in init.mp4 seg_00000.m4s seg_00001.m4s; do head -c 900 /dev/urandom > "$d/$f"; done; done
printf '#EXTM3U\n' > "$S/$V1/$REV/master.m3u8"; head -c 700 /dev/urandom > "$S/$V1/$REV/poster.jpg"
head -c 3000 /dev/urandom > "$S/$V2/original"

snap() { # <name> <required videos or "old">
  printf 'SKIPPED=0\nNAME=%s\nPREFIXES="db/local-test/daily/2026/11/01"\n' "$1" > "$T/state/db.env"
  cp "$T/videos.tsv" "$T/state/videos.tsv"
  local extra=""; [ "$2" = old ] || extra=",\"r2_required_videos\":$2"
  mkdir -p "$T/s3/bk/db/local-test/daily/2026/11/01"
  printf '{"label":"local-test","taken_utc":"%s","storage_objects":0,"r2_media_records":0,"r2_required_originals":0%s}' "$(date -u +%FT%TZ)" "$extra" > "$T/s3/bk/db/local-test/daily/2026/11/01/$1.json"
}
run() { BACKUP_STATE_DIR="$T/state" bash "$HERE/video-media-backup.sh" > "$T/out.txt" 2>&1; }
D="db/local-test/daily/2026/11/01"
rec() { cat "$T/s3/bk/$D/$1.videomedia.json"; }
copies() { find "$T/s3/bk/media/local-test/r2" -name '*.age' 2>/dev/null | wc -l | tr -d ' '; }
# (The R2-originals record of these snapshots is not under test: only lines about videos are.)
cover() { ( . "$HERE/lib.sh"; media_coverage "$D" "$1" ) | grep -i video; }
verify() { rm -rf "$T/rep"; KEY="$D/$1.tar.age" AGE_IDENTITY_FILE="$T/owner.key" OUT="$T/rep" bash "$HERE/video-media-verify.sh" > "$T/out.txt" 2>&1; }

N1=snap-1; snap $N1 2
cover $N1 | grep -q "^P .*videomedia"; ok $? "a snapshot with videos and no video record is not covered"
run; ok $? "a run with a ready and a processing video succeeds"
rec $N1 | grep -q '"videos":2,"objects":11,"backed_up":11,"missing":0' && rec $N1 | grep -q '"complete":true'; ok $? "record: 2 videos, 11 files, complete"
[ "$(copies)" = 11 ]; ok $? "every file has one encrypted copy"
! grep -rq "$V1" <(find "$T/s3/bk/media"); ok $? "no video id appears in a copy's key"
[ -z "$(cover $N1)" ]; ok $? "the snapshot is now covered"
verify $N1; ok $? "the verifier passes the good backup"

N2=snap-2; snap $N2 2; run; ok $? "the next night succeeds"
grep -q "0 new copied" "$T/out.txt" && [ "$(copies)" = 11 ]; ok $? "published files are not copied again"

# 2. Lost or incomplete.
victim="$(find "$T/s3/bk/media/local-test/r2" -name '*.age' | head -1)"; mv "$victim" "$T/victim"
verify $N1; [ $? -ne 0 ]; ok $? "the verifier fails when a copy is gone"
mv "$T/victim" "$victim"
printf '55555555-5555-5555-5555-555555555555\tready\t%s\t360p\tf\t1\n' "$REV" >> "$T/videos.tsv"
verify $N1; [ $? -ne 0 ] && grep -q "not in the inventory" "$T/rep/media-fails.txt"; ok $? "the verifier fails a database video the inventory does not hold"
sed -i '$d' "$T/videos.tsv"

mv "$S/$V1/$REV/720p/seg_00001.m4s" "$T/seg"
# A new generation has no copy of the lost segment to fall back on.
rm -rf "$T/s3/bk/media"
N3=snap-3; snap $N3 2; run; [ $? -ne 0 ] && rec $N3 | grep -q '"complete":false'; ok $? "a segment named by a playlist but absent makes the snapshot incomplete"
( . "$HERE/lib.sh"; media_findings "$D" "$N3" videomedia ) | grep -q "^P .*incomplete"; ok $? "and it does not count as covered"
mv "$T/seg" "$S/$V1/$REV/720p/seg_00001.m4s"
mv "$S/$V1/$REV/poster.jpg" "$T/poster"; rm -rf "$T/s3/bk/media"
N4=snap-4; snap $N4 2; run; [ $? -ne 0 ]; ok $? "a missing poster makes the snapshot incomplete"
mv "$T/poster" "$S/$V1/$REV/poster.jpg"
mv "$S/$V2/original" "$T/orig"; rm -rf "$T/s3/bk/media"
N5=snap-5; snap $N5 2; run; [ $? -ne 0 ]; ok $? "a processing video without its original makes the snapshot incomplete"
mv "$T/orig" "$S/$V2/original"

# 3. Switch off, and snapshots that need no video record.
( export BACKUP_LABEL=production PRODUCTION_BACKUP_ENABLED=true R2_MEDIA_BACKUP=0 BACKUP_BUCKET=aladdin-production-db-backups R2_ENDPOINT=https://a4c2b7ac45e58a81691b9165492ce6a2.r2.cloudflarestorage.com
  BACKUP_STATE_DIR="$T/state" bash "$HERE/video-media-backup.sh" > "$T/out.txt" 2>&1 ); rc=$?
[ "$rc" -ne 0 ] && grep -q "requires 2 video media files" "$T/out.txt"; ok $? "Production with videos and the switch off fails"
N6=snap-6; snap $N6 old
! cover $N6 | grep -q video; ok $? "a snapshot taken before videos were covered asks for no video record"
verify $N6; ok $? "and its restore test passes without one"
N7=snap-7; snap $N7 0
! cover $N7 | grep -q video; ok $? "a snapshot with no videos asks for no video record"

echo "video-media-backup-test: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
