# Personal projects

Approved by the owner on 2026-12-13 ("My projects" on the Personal account home). Schema: `supabase/migrations/20261213100001_personal_projects.sql`.

A Personal account's private note of a finishing project it is following. It is **not** `public.projects`: no organization, participant, RFQ or quote is attached to it, and nobody else can see it.

## Data

`public.personal_projects`: `id`, `owner_id` (users, deleted with the user), `title` (2 to 120 characters), `space_type` (`apartment`, `villa`, `office`, `shop`, `other`), `location` (optional, up to 120 characters), `stage` (`planning`, `products`, `execution`, `delivery`, `done`), `created_at`, `updated_at`.

## Invariants

- Only the owner reads a row (RLS). Nothing is granted to `anon`.
- Clients have no direct write access; writes go through `personal_project_save` and `personal_project_delete`, which act on the caller's own rows only.
- At most 50 projects per owner.
- The stage is set by the owner; the progress shown is derived from it.
