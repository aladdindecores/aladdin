# Video on Production: setup steps

The same setup as [Acceptance](video-acceptance-setup.md), on the live resources. **Every step is the owner's to run or approve.**
Nothing here has been run.

With `MEDIA_EDGE_DELIVERY_ENABLED=true` **every private image**, not only video, is served by the new Worker. A wrong key or
Worker setup breaks images on the live site. That is why the app flags come last, images first.

## 0. Before anything

The Production release (the pending migrations and the app deploy) is done. The video database functions come with those
migrations.

## 1. Database login for the media Worker

In the Production SQL editor, first check what `PUBLIC` may call in schema `net` (see
[the media Worker README](../../edge/media-worker/README.md), step 2); then run that step's SQL to create `media_edge_worker`
and type a new password at the prompt.

## 2. Hyperdrive

Cloudflare dashboard, Hyperdrive, Create: name `aladdin-media-edge`, **caching disabled**, Supabase session pooler (port 5432),
user `media_edge_worker.kkpkgjrweysgvhvkhzun`. Send the config **id** (not a secret): it replaces the placeholder in
`edge/media-worker/wrangler.toml` in a one-line PR.

## 3. R2 CORS and lifecycle

Bucket `aladdin-media-private`, Settings. Keep every rule already there and add CORS `PUT` from `https://aladdindecore.com` and
`https://www.aladdindecore.com` with headers `content-type` and `content-length`, and "abort incomplete multipart uploads after
7 days".

## 4. Deploy the two Workers

In GitHub, Environments, `cloudflare-production`, add `CLOUDFLARE_MEDIA_PRODUCTION_ENABLED=true` and
`CLOUDFLARE_TRANSCODE_PRODUCTION_ENABLED=true`. Run **Deploy Video Workers** from `main` (stage `media-check`, `media-deploy`, `transcode-check` or `transcode-deploy`): first `check` for each target,
then `deploy`. The media deploy creates the `media.aladdindecore.com` address on the zone.

## 5. Transcode secrets

Create an R2 API token limited to `aladdin-media-private` (Object Read & Write). Then, from the repository root, paste each value
at its prompt:

```bash
pnpm --dir edge/backend-worker exec wrangler secret put SUPABASE_SERVICE_ROLE_KEY -c ../../backend/cloudflare/transcode/wrangler.jsonc --env production
pnpm --dir edge/backend-worker exec wrangler secret put R2_ACCESS_KEY_ID -c ../../backend/cloudflare/transcode/wrangler.jsonc --env production
pnpm --dir edge/backend-worker exec wrangler secret put R2_SECRET_ACCESS_KEY -c ../../backend/cloudflare/transcode/wrangler.jsonc --env production
```

## 6. Ticket key

Run **right after a release is promoted**: a secret change deploys the Worker's latest uploaded version, and the script refuses
when that is not the one serving traffic. Token and shell steps as on Acceptance, step 4, with `--production`:

```bash
node scripts/hosted-db/media-edge-ticket-key.mjs --production
```

That only checks. Then add `--apply`.

## 7. App flags (two separate small PRs)

First `MEDIA_EDGE_ORIGIN="https://media.aladdindecore.com"` and `MEDIA_EDGE_DELIVERY_ENABLED="true"` in the `production` vars of
`frontend/wrangler.jsonc`; release and **check that images load**. Only then `VIDEO_ENABLED="true"`.

## 8. Test

Upload a video, wait for "ready", attach it to a product, approve it as admin, play it as a customer, delete it and confirm it
stops playing.

## Rollback

Remove `VIDEO_ENABLED`, then `MEDIA_EDGE_DELIVERY_ENABLED`, and release. No data changes.

## Not checked

- Whether the backup kit covers video files and their renditions.
- The `net` schema grants and the existing rules on `aladdin-media-private`.
