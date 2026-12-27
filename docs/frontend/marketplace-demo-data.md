# Marketplace sample (dummy) data

What on `/market` is sample content when `NEXT_PUBLIC_MARKETPLACE_DEMO=true`. Since 2026-12-27 the preview does not set it (owner decision), so it only shows in local development that
sets it. The code honours it in local development and on a `staging` build, never on Production (`isMarketplaceDemoEnabled()` in `frontend/src/lib/env`).

## Sample

| What | Detail | Source |
| --- | --- | --- |
| Deals strip | "Aladdin Deals" bar above the header | `demo-content.ts` |
| Campaign hero | "Last Chance"; its date is always 48 hours from the page load | `demo-content.ts` |
| Hero side offers | Extra 25% on brands; extra 15% on decoration, up to 120 EGP | `demo-content.ts` |
| Shortcut tiles | Deals, flash sale, extra discount, play and win, vouchers, reward points, for professionals. None of the first six has a feature behind it; they jump to the offers banner. "For professionals" opens real sign-up | `demo-content.ts` |
| Percent banner | Up to 30% off wood alternatives | `demo-content.ts` |
| Flash deals | 4 products; the countdown restarts at 12:36:25 on every load | `demo-content.ts` |
| Recently viewed | 4 products, replaced by the viewer's own history once they open a real product | `demo-content.ts` |
| Collection banner | "Create your space" | `demo-content.ts` |
| Newsletter | The form saves nothing and says so | `demo-content.ts` |
| Images | `public/assets/pages/marketplace/home/` | |

The sample products are the home's flash deals and recently viewed cards. They cannot be added to the cart.

## Real, even with the sample content on

New arrivals, category rows and verified showrooms on the home; the category list, hover menus and category pages
(`/market/<type>`); search (`?q=`); `?category=<category>`; product and seller pages; cart, checkout, orders, invoices and returns. On local development and the preview these read and write
the Acceptance project, so what they show there is Acceptance test data.

## Category pages

Since 2026-12-26 the category pages are not sample content: every environment builds them from the published catalog,
so they look the same everywhere and differ only by what each database holds. The catalog has no "price before
discount", so they show no discount badges, flash rail or discounted-only filter. The home's sample sections above
still exist only where the flag is on; elsewhere the home shows what an admin published in the page builder.
