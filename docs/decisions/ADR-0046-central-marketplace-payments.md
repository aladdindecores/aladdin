# ADR-0046 — Buyers pay Aladdin for marketplace orders

- Status: Accepted (owner decision, 2026-12-24). Implementation in seven stages; stage 1 (settings and ledger) changes no order.
- Supersedes: DL-08 in [`MARKETPLACE.md`](../marketplace/MARKETPLACE.md) and point 6 of [ADR-0028](ADR-0028-public-b2c-marketplace.md) (the showroom delivers and collects). Agrees with DL-15 (Aladdin receives the money).

## Purpose

Today the buyer pays the showroom directly, so Aladdin can neither refund a buyer nor take a commission. The refund policy the owner wants to publish needs both.

## Current decision

- The buyer pays Aladdin, by InstaPay to Aladdin's account or in cash. Cards come later on the same ledger.
- Aladdin's courier delivers by default. A showroom delivers its own orders only when an admin allows it.
- Showroom share = products − commission + delivery fee (only when it delivers itself). Balance = share − cash it collected. Positive: Aladdin pays the showroom. Negative: the showroom owes Aladdin.
- Aladdin holds the money until the return period ends, then pays on a fixed day.
- Commission, hold, payout day, deposit, who bears lost shipping and the other rules are admin settings. Every save is a new immutable version with a reason. An order keeps the terms it was placed with.
- A refund for a defective, damaged or late order is always full. No setting changes that.
- Every movement of money is a balanced, append-only ledger transaction. A mistake is corrected by a reversal.

## Rationale

One party holds the money, so one party can return it. Versioned settings let the owner follow a lawyer's or an accountant's advice without a code change. A double-entry ledger proves at any moment who holds what.

## Scope

Marketplace orders only. RFQ, quotations and platform subscriptions are unchanged. Details: [design](../superpowers/specs/2026-12-24-central-payment-design.md), [stage 1 plan](../superpowers/plans/2026-12-24-central-payment-stage-1.md).

## What is deferred

Card gateway, automatic payouts, a shipping-company integration, and a different delivery method per zone.

## Consequences

- Until stage 3 ships, the code still follows the old rule: the showroom collects.
- The published Terms say Aladdin does not collect payments between users. They change together with the refund policy in stage 7.
- Before launch a lawyer must confirm whether collecting for showrooms needs a licence or a contract with a payment company, and whether article 17 or article 40 of Law 181/2018 governs shipping on a change of mind.
- An accountant must confirm who issues the invoice and how the commission is taxed.

## Related files

- `supabase/migrations/20261225090001_marketplace_payments_foundation.sql`
- [`marketplace-ledger.md`](../database/marketplace-ledger.md)
