# Aladdin (علاء الدين)

**AI-first operating system for Egypt's finishing, construction, interior design, furnishing, supply and professional-services sector.**
B2B-first, with a connected consumer layer for advice, discovery and projects. Live at **[aladdindecore.com](https://aladdindecore.com)**.

Aladdin is **consultation-first**, not a price-war marketplace. It follows one value chain:

**Need → Advice → Discovery → Trusted Match → RFQ → Quote → Decision → Execution → Follow-up.**

It has three surfaces: **B2C** (buyers and homeowners), **B2B** (showrooms, suppliers, contractors, Sales teams) and **Admin**. The product is bilingual, **English and Arabic (RTL)**, with light and dark themes, built for Egypt (EGP, real Cairo localities).

## What is in the box

| Area | What it covers |
|---|---|
| **Marketplace** (`/market`) | Public storefront: product types, product pages, search and filters, cart, checkout and orders, returns, ratings and reviews, a wishlist for account holders, delivery estimates by area, product photos and video. |
| **Accounts** | One identity per person. Nine public account types (Showroom, Supplier, Manufacturer, Importer, Contractor, Engineer, Craftsman, Sales Team, Personal). Businesses are organizations with memberships, branches and capabilities. Sign in with a mobile number or email and a password, or Google / Facebook. |
| **Showroom workspace** (`/showroom`, `/b2b`) | Catalog, offers, orders, returns, quotations, customers and leads, team and verification. |
| **Admin** (`/admin`) | Users and organizations, business verification, marketplace moderation, site content builder, read-only View-As, backups console. |
| **Media** | Images and video stored in Cloudflare R2, served by a media Worker. Video is transcoded to adaptive HLS. |

## Tech stack

| Layer | Choice |
|---|---|
| Web app | Next.js (App Router), React, TypeScript strict, Tailwind, Zod |
| Data | Supabase: Postgres, Auth, Storage, RLS, Realtime. The schema lives only in SQL migrations. |
| Specialized service | Python 3.12 / FastAPI (`backend/`): AI, documents and video workers. It is not the CRUD backend. |
| Hosting | Cloudflare Workers (the web app, through OpenNext) and Cloudflare Containers (FastAPI) |
| Edge workers | `edge/`: backend, media, WhatsApp OTP and marketplace-timers Workers |
| Tooling | `pnpm` (Node) and `uv` (Python) only |

The reasoning is recorded as ADRs in [`docs/decisions/`](docs/decisions/). Start with [ADR-0001](docs/decisions/ADR-0001-approved-architecture.md) (architecture), [ADR-0002](docs/decisions/ADR-0002-database-migrations.md) (migrations) and [ADR-0021](docs/decisions/ADR-0021-cloudflare-workers-frontend.md) (Cloudflare).

## Repository layout

```
aladdin/
├── frontend/     Next.js web app (pnpm)
├── backend/      FastAPI service (uv)
├── edge/         Cloudflare Workers: backend, media, WhatsApp OTP, marketplace timers
├── supabase/     migrations (the schema), seed, pgTAP tests, permission contracts
├── docs/         architecture, product, ADRs, database, security, operations, guides
├── scripts/      repo and hosted-database tooling
├── design/       design tokens
├── assets/       brand source assets
├── data/         local dev data and samples
└── .github/      CI and deployment workflows
```

## Getting started

**You need:** Node.js 20.9 or newer, pnpm 9, Python 3.12 with [uv](https://docs.astral.sh/uv/), and Docker (for the local Supabase stack).

```bash
pnpm install                                  # Node dependencies and the Supabase CLI

pnpm supabase start                           # local Supabase (Docker)
pnpm supabase db reset                        # apply migrations and seed

cp frontend/.env.example frontend/.env.local  # then fill it in, see below
pnpm dev                                      # web app on http://localhost:3000
```

Fill `frontend/.env.local` from `pnpm supabase status` (the local URL and anon key). Only `NEXT_PUBLIC_*` values reach the browser; everything else is server-only. Never commit `.env.local`. Setup guides: [frontend](docs/guides/frontend-setup.md), [backend](docs/guides/backend-setup.md), [Supabase](docs/guides/supabase-setup.md), [environment rules](docs/security/secrets-and-environments.md).

Without Docker you can point the local app at the shared Acceptance project instead; read the warning in [`docs/guides/supabase-setup.md`](docs/guides/supabase-setup.md) first, because local actions then write shared data.

**Backend (optional):**

```bash
cd backend && uv sync && cp .env.example .env
uv run uvicorn app.main:app --reload          # http://localhost:8000/health
```

## Checks

```bash
pnpm typecheck && pnpm lint && pnpm test      # frontend: types, lint, unit tests
pnpm --filter frontend e2e                    # Playwright end-to-end

cd backend && uv run ruff check . && uv run pytest
pnpm supabase test db                         # pgTAP database tests (needs the local stack)
```

Pull requests run these in GitHub Actions: frontend, backend, docs, the Cloudflare build, migration policy, Supabase RLS tests and the auth CAPTCHA suite.

## Database migrations

SQL migrations in `supabase/migrations/` are the only source of truth for the schema ([ADR-0002](docs/decisions/ADR-0002-database-migrations.md)).

```bash
pnpm supabase migration new <descriptive_name>
pnpm supabase db reset                         # re-apply everything locally
```

- A migration that adds or changes a function needs its permission contract in `supabase/permissions/`.
- Never push migrations or reset a hosted database from a laptop. Hosted changes go through the reviewed workflow: [`docs/database/migration-strategy.md`](docs/database/migration-strategy.md).

## Deployment

The web app runs on **Cloudflare Workers** and FastAPI on **Cloudflare Containers**, reached only through a service binding at `/api/backend`. Each environment is built with its own values. Production is released only by a manual, approval-gated workflow. See [`docs/guides/cloudflare-frontend.md`](docs/guides/cloudflare-frontend.md) and [`docs/operations/deployment-overview.md`](docs/operations/deployment-overview.md).

## Security

- Row Level Security is mandatory on tenant, user, verification, sales and file data, and every policy has a test.
- Service-role keys and other server secrets never reach the browser.
- The FastAPI service takes identity from the verified Supabase JWT, never from the request body.
- Sign-in and sign-up are protected by Cloudflare Turnstile, verified by Supabase Auth.

Details: [`docs/security/security-model.md`](docs/security/security-model.md). To report a vulnerability, contact the maintainers privately rather than opening a public issue.

## Contributing

1. Read [`AGENTS.md`](AGENTS.md) and the `AGENTS.md` closest to the files you change. They are the source of truth for coding conventions.
2. Work on a branch and open a pull request against `main`.
3. Add or update tests, and run the checks above.
4. Add a short entry to [`docs/operations/AGENT_WORK_LOG.md`](docs/operations/AGENT_WORK_LOG.md), newest first.

## Project memory

These files carry decisions that must not live only in chat or prompts. Read them before changing product, architecture or UI:

1. [`docs/product/PRODUCT_DIRECTION_GUIDE.md`](docs/product/PRODUCT_DIRECTION_GUIDE.md): product direction and guardrails
2. [`docs/architecture/ARCHITECTURE_GUIDE.md`](docs/architecture/ARCHITECTURE_GUIDE.md): the active architecture
3. [`UI-UX/UI_UX_SYSTEM_GUIDE.md`](UI-UX/UI_UX_SYSTEM_GUIDE.md): design system and UX rules
4. [`docs/operations/AGENT_WORK_LOG.md`](docs/operations/AGENT_WORK_LOG.md): session log and unfinished work
5. [`docs/operations/RUNTIME_STATE.md`](docs/operations/RUNTIME_STATE.md): the current live state

Full documentation map: [`docs/README.md`](docs/README.md). The product design lives in a private Pencil file (`UI-UX/design.pen`, not in this repository).
