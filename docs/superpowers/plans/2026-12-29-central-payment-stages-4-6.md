# Central Payment, Stages 4 to 6 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An order paid to Aladdin can be delivered, paid out to its showroom, returned and refunded, end to end.

**Architecture:** `20261230095001_marketplace_central_money.sql` holds every amount and every ledger event. Each stage is one migration that moves an order and calls those functions; no stage computes money itself. The three stages are built at the same time, so each one owns its files and functions.

**Spec:** `docs/superpowers/specs/2026-12-24-central-payment-design.md`, ADR-0046, and the approved mockup (owner's machine).

## Global Constraints

- Only orders with `payment_terms_version` follow these flows. Every other order, screen and answer stays as it is.
- An order follows its own terms (`app.marketplace_order_terms`). Limits on a showroom's account use the current settings.
- Money is computed in the database; a screen only prints it.
- The delivery code is shown to the buyer only: never in an answer to a courier, a showroom, an admin, a log, an event or a notification.
- A showroom sees its own account only. A courier sees the jobs assigned to them only.
- Every text in Arabic and English, light and dark, RTL and LTR, no overflow at 320 px.

## Shared contract

| Function | Called by | When |
|---|---|---|
| `app.marketplace_order_settle(order, courier, actor)` | stage 4 | status became `delivered` |
| `app.marketplace_order_refused(order, actor)` (hook, stage 6 writes it) | stage 4 | an undelivered order is back at the showroom, status `returned` |
| `app.marketplace_return_courier_step(return, step, actor)` (hook, stage 6 writes it) | stage 4 | a `return` job: `picked_up`, `done` |
| `app.marketplace_job_assign(kind, order, return, courier, actor)` (stage 4 writes it) | stage 6 | never directly: the admin assigns return jobs on the couriers page |
| `app.marketplace_showroom_stop(org)` (hook, stage 5 writes it) | checkout | `null`, `cash`, `all` |
| `app.marketplace_buyer_cash_stopped(buyer)` (hook, stage 6 writes it) | checkout | the buyer refused too many cash orders |
| `app.marketplace_order_handover_json(order, for)` (hook, stage 4 writes it) | the order document | `handover` |

Tables `marketplace_couriers` and `marketplace_courier_jobs` exist and are closed; stage 4 writes them.
Ledger keys: `cash:<order>`, `settle:<order>`, `refused:<order>`, `return:<return>[:n]`, `refund:<return or order>` (stage 6), `handover:<hand-over>` (stage 4), `payout:<settlement>` and `debt:<settlement>` (stage 5).

## Stage 4: delivery

- Migration `20261230100001_marketplace_central_delivery_flow.sql`, test `504_…`, helper names `pg_temp.patch_central_delivery*`. Owns `app.marketplace_order_apply`, `app.marketplace_order_actions`, `public.marketplace_seller_order_action`, `app.marketplace_order_notify`.
- Permission `marketplace_couriers.manage` (couriers, assigning, confirming cash: Super Admin and Administrator), `marketplace_delivery.deliver` (new system role `courier`, invited through the existing staff invitation).
- A 4-digit code per order, made when the order leaves (delivery) or is ready (pickup). Five wrong codes block it; an admin with `marketplace_couriers.manage` makes a new one. Without the right code nobody records a delivery.
- Our courier: `ready` → assigned → picked up (`shipped`) → code → `delivered`. Attempt 1 fails: a new date. Refused, or attempt 2 fails: `delivery_failed`, brought back, showroom's stock, `returned`, then the refused hook.
- The showroom's own delivery uses the same code and the same two attempts. Pickup: code, or "not collected".
- Cash stays on the courier until an admin confirms the hand-over: table `marketplace_cash_handovers`, ledger `platform_cash` + / `courier_cash` −.
- A buyer cancels free of charge until the order is `ready`. A showroom that cancels a `ready` order cancels its job too.
- Screens: `/courier` (one phone screen: today's trips, what to collect, the code, cash with you), `/admin/marketplace/couriers` (assign, cash, couriers), the buyer's code card, the showroom's steps.

## Stage 5: accounts

- Migration `20261230110001_marketplace_central_accounts.sql`, test `505_…`, helper names `pg_temp.patch_central_accounts*`.
- What an order still owes or is owed = `app.marketplace_order_seller_net(order)` − what settlements already took from it. Due on its payday, and not while `app.marketplace_order_open_case(order)`.
- `marketplace_settlements` (direction `payout` or `debt`, amount, transfer reference, who, when, state) and `marketplace_settlement_orders` (signed amount per order). One payout groups every due order of a showroom; with `auto_deduct`, what the showroom owes is taken off it. Zero closes without a transfer.
- A debt: the showroom uploads its transfer receipt (same upload path as payment receipts), an admin confirms or refuses.
- `app.marketplace_showroom_stop`: more than `max_owed_egp`, or a debt later than payday + `owed_grace_days`, gives `owed_action`.
- Where Aladdin sends the money: the showroom's own InstaPay account from its payment settings. No account: the payout waits and both sides see why.
- Permission `marketplace_payouts.manage`. Screens: `/admin/marketplace/accounts` (to pay, owed to us, done), `/showroom/marketplace/account` (balance, each order's sum, dates, upload a receipt).

## Stage 6: returns and refunds

- Migration `20261230120001_marketplace_central_refunds.sql`, test `506_…`, helper names `pg_temp.patch_central_refunds*`. Owns every `marketplace_*return*` function and `public.admin_marketplace_order_refund`.
- A return of such an order carries `money_reason` (`change_mind`, `defect`, `damage`, `late`), decided from the chosen reason. A new reason "delivered late" is offered only when the order was late.
- When the showroom confirms the goods came back: `app.marketplace_refund_post`. The admin then sends the money (`refund:` key, transfer number required) within 7 days. Nobody sends cash.
- The exception, before the money is sent: refund in full and/or another bearer, with a reason. It reverses the posted entry and posts it again (`:2`, `:3`), and never lowers the refund.
- `cash_refund_by = seller`: the showroom sends back the cash it holds, Aladdin sends the prepaid part. Otherwise the showroom's cash is a debt due in `cash_refund_days`.
- A refused order: the hook posts `refused:<order>`, then `refund_due` or `not_collected`.
- No partial offers on these orders. The published refund policy and law 181/2018 let the buyer choose an exchange for a fault, so the existing exchange flow stays for `defect` and `damage` (a wrong product too) and is hidden for `change_mind` and `late`. An exchange posts no refund, only the way back: kind `exchange_shipping`, key `exchange:<return>`, borne as a refund for the same reason would be.
- A buyer who refused `refused_cash_limit` cash orders pays by InstaPay (0 = never stopped).
- Screens: `/admin/marketplace/refunds` (cancelled, refused and returned orders in one list, the exception), the buyer's return form with the exact amount before sending, the showroom's return steps.

## After the three

- [x] Merge the stages, one full trial per case of the mockup in one test file with the invariant (the holders add up to the order total after every step).
- [x] Policy and terms texts (stage 7).
- [ ] CI on the pull request, `supabase-rls` included.
- [ ] The trial on Acceptance with the switch on, then off.
