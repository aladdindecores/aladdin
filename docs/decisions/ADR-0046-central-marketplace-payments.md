# ADR-0046 — Buyers pay Aladdin for marketplace orders

- Status: Accepted (owner decision, 2026-12-24). Implementation in seven stages; stage 1 (settings and ledger) and stage 2 (delivery prices, behind a switch that is off) change no order.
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

### Delivery price (stage 2)

Everything here applies only while `marketplace_platform_settings.central_payment_enabled` is on. It starts off, and while it is off every answer is the one of before: the showroom's own fee per place.

- Aladdin's price list is one versioned document. It has three zones, three sizes, a normal and a fast price, and delivery days. A governorate follows one zone. A place inside it may follow another zone, have its own prices, or not be served.
- The size of an order is the largest size among its product types. Enough pieces of one type raise that type one size.
- A showroom that delivers itself writes a price per zone and size. Up to 20% above the reference works; above that the price is marked high for an admin; above 50% it waits and buyers keep the last working price. Both percentages are settings.
- With the switch on, the fee the showroom wrote per place is not used. Its free-delivery minimums still are.
- Fast delivery arrives the day after preparation. At first only Aladdin's courier offers it; a setting opens it to showrooms.
- Two offers can make normal delivery free: the showroom's, for its own products, and Aladdin's, with a minimum, zones and an end date. Whoever makes the offer pays. A showroom whose own offer is reached is free at its own cost. The goods of the remaining showrooms our courier delivers for are added together and compared with Aladdin's minimum; when they reach it, up to a set number of them (3 at first, dearest delivery first) are free at Aladdin's cost (owner, 2026-12-28). A buyer who chooses fast delivery pays only the difference.
- Each showroom in a cart is a separate order with its own fee. Checkout still takes one showroom at a time, so the pooled minimum shows in the cart only.
- A business confirms its e-mail with a single-use link sent to it. This is separate from the person's sign-in and contact e-mail. A changed address starts unconfirmed.
- An order stores what its delivery was priced from (`marketplace_orders.delivery_basis`). It is internal and no screen returns it.

## Rationale

One party holds the money, so one party can return it. Versioned settings let the owner follow a lawyer's or an accountant's advice without a code change. A double-entry ledger proves at any moment who holds what.

## Scope

Marketplace orders only. RFQ, quotations and platform subscriptions are unchanged. Details: [design](../superpowers/specs/2026-12-24-central-payment-design.md), [stage 1 plan](../superpowers/plans/2026-12-24-central-payment-stage-1.md), [stage 2 plan](../superpowers/plans/2026-12-26-central-payment-stage-2.md).

## What is deferred

Card gateway, automatic payouts, a shipping-company integration, and a different delivery method per zone.

## Consequences

- The switch must stay off for real buyers until stage 3 ships: with it on, buyers see Aladdin's delivery prices but still pay the showroom.
- Until stage 3 ships, the code still follows the old rule: the showroom collects.
- The published Terms say Aladdin does not collect payments between users. They change together with the refund policy in stage 7.
- Before launch a lawyer must confirm whether collecting for showrooms needs a licence or a contract with a payment company, and whether article 17 or article 40 of Law 181/2018 governs shipping on a change of mind.
- An accountant must confirm who issues the invoice and how the commission is taxed.

## Related files

- `supabase/migrations/20261225090001_marketplace_payments_foundation.sql`
- `supabase/migrations/20261228100001_marketplace_delivery_price_list.sql`, `20261228100002_marketplace_showroom_delivery.sql`, `20261228100003_marketplace_central_delivery_terms.sql`
- [`marketplace-ledger.md`](../database/marketplace-ledger.md)
