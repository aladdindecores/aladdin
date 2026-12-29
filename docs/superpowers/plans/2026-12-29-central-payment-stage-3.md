# Central Payment, Stage 3: The Buyer Pays Aladdin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A buyer transfers to Aladdin's InstaPay account. The showroom sees the order only after an admin confirms the money arrived.

**Architecture:** One migration adds the `awaiting_payment` status, a single confirm function and the admin calls around it. An order carries the terms it was placed with, so the switch decides new orders only. The screens read `payee` from the order and the quote.

**Tech Stack:** Supabase SQL + pgTAP, Next.js App Router, React, TypeScript strict, zod, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-central-payment-design.md`, ADR-0046

## Global Constraints

- Everything is behind `central_payment_enabled`. With it off, every answer is the one of before.
- An order follows the terms it was placed with (`payment_terms_version`), never the current switch.
- Functions change through guarded patches on their latest version, not on the November file.
- Every text in Arabic and English; light and dark; RTL and LTR; no overflow at 320 px. Money is computed in the database.
- Checkout keeps one showroom per order. No migration is applied to a hosted database by this plan.

## Tasks

- [x] **1. Database.** `20261229100001_marketplace_central_payment_orders.sql`, permission contract, `502_marketplace_central_payment_orders_test.sql`.
  - `app.marketplace_payment_confirm(order, amount, source, reference, actor)`: the only confirmation; the card webhook will call it with a null actor.
  - `public.admin_marketplace_receipt_review(order, proof, received)`, `public.admin_marketplace_order_refund(order, sent, reference)`, `public.admin_marketplace_receipts(tab, limit, offset)`.
  - Permissions: `marketplace_receipts.review` (Super Admin, Administrator), `marketplace_payouts.manage` (Super Admin).
- [x] **2. Admin.** InstaPay account in the payment settings; `/admin/marketplace/receipts` with three tabs. Every decision asks once more.
- [x] **3. Buyer and showroom.** `awaiting_payment` on the order pages, the new-receipt request first on the page, checkout and thank-you texts, the showroom's payment page.
- [x] **4. Docs.** ADR-0046, ledger, order model, runtime state, work log.
- [ ] **5. CI** on the pull request, `supabase-rls` included.
- [ ] **6. Trial on Acceptance** with the switch on: pay, refuse, pay again, confirm, cancel, send back. Then switch it off.

## Rules this plan fixes

- A refused receipt can still be confirmed while the order waits: money can arrive late.
- After a refusal and 48 hours without a new receipt nothing is owed: the last review found no money.
- A buyer who cancels with an unreviewed or confirmed receipt is owed a refund or an answer, and the payouts admins are told.
- "No transfer was found" is possible only when the money was never confirmed.
- The page opens on the money to send back when no receipt is waiting, because a notification link cannot carry a tab.
