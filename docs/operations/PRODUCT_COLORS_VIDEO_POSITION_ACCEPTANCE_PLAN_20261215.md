# Product video position and product colours: Acceptance apply plan - 2026-12-15

Status: **not applied** to Acceptance or Production. The audit-action fix below is already in `20261214110001` on branch `fix/product-colors-audit-action` (not pushed). Every step that writes needs the owner's own GO.

Read-only check on 2026-12-15 (Supabase connector): Acceptance (`nxossqhdfltcqdwvbewi`) and Production (`kkpkgjrweysgvhvkhzun`) both end at
history `20261213130001`. Two migrations in `main` are on neither:

| Version | What | Touches |
| --- | --- | --- |
| `20261214100001_marketplace_product_video_position` | nullable `position smallint` on `marketplace_product_videos` + CHECK 0..20; functions `marketplace_product_video_position_set` / `marketplace_product_video_position` | expand-only |
| `20261214110001_marketplace_product_colors` | `marketplace_products.color_items jsonb not null default '[]'` + CHECK (array, <= 12); functions `marketplace_seller_product_colors_set` / `_get` | expand-only; ADD COLUMN with a constant default (no table rewrite on PG 11+) |

Acceptance today: neither column exists; the five `app.*` helpers both migrations call exist; 16 products, 1 video row (it keeps `position = NULL`, "after the last image").

## Blocker found: `product.colors_set` is not in the audit allow-list

`marketplace_seller_product_colors_set` calls `app.record_audit_event('product.colors_set', ...)`. `public.audit_log` has CHECK `ck_audit_action_known`,
and Acceptance's definition does **not** contain `product.colors_set` (it does contain `product.audiences_set`; checked with `pg_get_constraintdef`).
The migration never calls `app.audit_actions_add(...)`. So the colour save would raise a CHECK violation at runtime, after the migration applies cleanly.

Fix before applying (new migration, not an edit of an applied one; nothing is applied yet so editing `20261214110001` in place is also possible, owner's call):

```sql
select app.audit_actions_add(array['product.colors_set']);
```

Put it at the top of `20261214110001` (preferred while it is unapplied anywhere) and add a pgTAP case that calls `marketplace_seller_product_colors_set`
once. The permission contract `supabase/permissions/20261214110001.json` does not change (no new function).

## Steps (Acceptance only)

1. Land the audit-action fix above in `main`; check CI `supabase-rls` is green (the permission contracts for `20261214100001` and `20261214110001` are hand-derived; CI is the authority).
2. From a clean checkout equal to `origin/main`, in PowerShell with Git Bash, the gate script that earlier Acceptance applies used:
   `& "C:\Program Files\Git\bin\bash.exe" scripts/hosted-db/acceptance-apply.sh` (read its `--help` for the plan name first; it was bypassed on 2026-12-13, so its post-checks have not run for the recent migrations).
   Alternative used before, with the owner's approval: `supabase db push` / the connector in one guarded transaction, history row included.
3. Expected history afterwards: the 320 files in the repo today (318 applied now + these two), latest `20261214110001`; confirm the count from `list_migrations`.
4. Post-checks (read only):
   - `select column_name from information_schema.columns where (table_name, column_name) in (('marketplace_product_videos','position'),('marketplace_products','color_items'));` returns 2 rows.
   - The four new functions exist, are `SECURITY DEFINER`, executable by `authenticated` only (none for `anon`, `public`, `service_role`).
   - `ck_audit_action_known` contains `product.colors_set`.
5. Browser check on the preview frontend as the Showroom test seller: set a colour list on a product and save; drag the video among the images and save; reload and see both kept. A second org's user must get `mp:not_found` / `mp:not_permitted` on the same product ids.

## Rollback

Both are expand-only, so the frontend of an older commit keeps working. Forward-fix only, no `down` migration: drop the four functions, then the two constraints, then the two columns. Safe while `color_items` is still `'[]'` everywhere and `position` is NULL; once sellers have saved colours, keep the column and only drop the functions.

## Production

Not part of this plan. Note: plan `prod-marketplace-seller` (scripts/hosted-db) still lists five pending migrations from ledger 315, but the live Production ledger already holds `20261213110001`, `20261213120001` and `20261213130001` (318); update the plan's `applied`/`pending` before running its preflight. It needs its own plan (`prod-product-colors-video-position`, history 318 -> 320 with the fix inside) and a restore-tested snapshot taken after the last Production write. The Production ledger is at 318 today (latest `20261213130001`), later than the 315 that `RUNTIME_STATE.md` last recorded.
