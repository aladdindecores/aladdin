# Marketplace ledger

The record of Marketplace money once buyers pay Aladdin ([ADR-0046](../decisions/ADR-0046-central-marketplace-payments.md)).
Schema: `supabase/migrations/20261225090001_marketplace_payments_foundation.sql`. Tests: `supabase/tests/497_marketplace_ledger_test.sql`.

**What writes to it today** (`20261229100001`, `20261230101001`, `20261230102001`, `20261230110001` and `20261230120001`, only for orders paid to Aladdin):

| Key | When | Lines |
|---|---|---|
| `collect:<order>` | a full InstaPay payment is confirmed | `platform_cash` + · `buyer_held` − |
| `deposit:<order>` | a deposit is confirmed | `platform_cash` + · `buyer_held` − |
| `cancel_refund:<order>` | Aladdin returned the money of a cancelled order | `buyer_held` + · `platform_cash` − |
| `cash:<order>` | the order is delivered and cash was due | `courier_cash` + (or `seller_payable` + when the showroom delivers) · `buyer_held` − |
| `settle:<order>` | the order is delivered | `buyer_held` + · `seller_payable` − · `commission_income` − · `delivery_income` ± |
| `handover:<cash handover>` | an admin confirms the cash a courier gave back | `platform_cash` + · `courier_cash` − |
| `payout:<settlement>` | an admin transferred a showroom's due amount (`20261230110001`) | `seller_payable` + · `platform_cash` − |
| `debt:<settlement>` | an admin saw the money a showroom owed (`20261230110001`) | `platform_cash` + · `seller_payable` − |
| `refused:<order>` | a refused order is back at the showroom: the shipping kept from the buyer and who bears the rest | as `app.marketplace_refund_post` splits them |
| `return:<return>` | the showroom confirmed the returned products | as `app.marketplace_refund_post` splits them |
| `<key>:reversed`, then `<key>:2`, `:3`… | an admin made an exception before the money was sent | the reversal, then the same event again with the new terms |
| `refund:<return or order>` | Aladdin transferred the refund to the buyer | `buyer_held` + · `platform_cash` − |
| `refund:<return or order>:seller` | the showroom transferred its cash part to the buyer itself | `buyer_held` + · `seller_payable` − |
| `exchange:<return>` | the way back of an exchanged product, on whoever bears that reason | `exchange_shipping` transaction, no refund |

Money found only after the cancellation is posted as received and returned together. A courier's statement that they gave the cash back posts nothing; only the admin's confirmation does.

**Showroom accounts.** `payout` and `debt` carry no order. Which orders a transfer covered is in `marketplace_settlement_orders` (+ went to the showroom, − came off it), and what an order still owes is `app.marketplace_order_seller_net(order)` minus those rows of settlements that were not refused. So the ledger balance of a showroom equals what is left on its orders, minus its receipts under review. Equal sums close with a payout of 0 and no ledger entry. Tests: `supabase/tests/505_marketplace_central_accounts_test.sql`.

## Rules

- Every writer goes through `app.marketplace_ledger_post`. No client role, `service_role` included, can read the tables or execute the functions; a later stage calls them from its own `SECURITY DEFINER` function, after its own permission check.
- A transaction has at least two lines and they sum to exactly zero.
- **Positive is a debit** (money held or a cost grows). **Negative is a credit** (a debt or income grows).
- Each event has one idempotency key, for example `collect:<order id>`. The same key with the same content returns the first transaction; the same key with other content is refused.
- A mistake is corrected with a reversal (`app.marketplace_ledger_reverse`), never an edit. A transaction is reversed once, and a reversal is not reversed.

## Accounts

| Account | Meaning | Needs |
|---|---|---|
| `platform_cash` | money Aladdin has received | nothing |
| `courier_cash` | cash a courier has not handed over | `courier` |
| `buyer_held` | the buyer's money, not yet earned by anyone | an order |
| `seller_payable` | what Aladdin owes the showroom (negative), or the reverse (positive) | `seller` |
| `commission_income` | Aladdin's commission | nothing |
| `delivery_income` | delivery fees Aladdin keeps | nothing |
| `shipping_cost` | shipping Aladdin decided to bear | nothing |

`app.marketplace_ledger_seller_balance(org)` flips the sign for reading: positive means Aladdin owes the showroom, negative means the showroom owes Aladdin.

## Examples

Products 9,800, delivery 200, commission 5% of the products (490).

**Aladdin's courier collects cash.** The showroom is owed 9,310.

| Transaction | Lines |
|---|---|
| collect | `courier_cash` 10,000 · `buyer_held` −10,000 |
| handover | `platform_cash` 10,000 · `courier_cash` −10,000 |
| settle | `buyer_held` 10,000 · `seller_payable` −9,310 · `commission_income` −490 · `delivery_income` −200 |

**The showroom delivers and collects cash.** The showroom owes 490.

| Transaction | Lines |
|---|---|
| collect | `seller_payable` 10,000 · `buyer_held` −10,000 |
| settle | `buyer_held` 10,000 · `seller_payable` −9,510 · `commission_income` −490 |

**The showroom delivers after a 2,940 deposit to Aladdin.** The showroom is owed 2,450.

| Transaction | Lines |
|---|---|
| deposit | `platform_cash` 2,940 · `buyer_held` −2,940 |
| collect | `seller_payable` 7,060 · `buyer_held` −7,060 |
| settle | `buyer_held` 10,000 · `seller_payable` −9,510 · `commission_income` −490 |
