# Marketplace content: one design, real data

There is one Marketplace design in every environment (local, preview, Production). The former `NEXT_PUBLIC_MARKETPLACE_DEMO`
flag and its sample content were removed on 2026-12-27 on the owner's instruction.

| What | Where it comes from |
| --- | --- |
| Banners and shortcut tiles | Built-in layout (`DEFAULT_MARKETPLACE_HOME`), until Admin publishes its own page |
| Category list | The owner's 15 product types (`category-order.ts`), plus any other published type |
| Category names and pictures, footer | Built in (`market-chrome.ts`), unless the published Admin page changes them (`categories`, `footer`) |
| Products, category pages, filters, hover menus | The published catalog of that environment |
| What "add section" starts from in Admin | `home-templates.ts` |

Not shown because nothing is built behind them: flash-deal countdown (the section can be published for a real window),
old price and discounts, newsletter, vouchers, play and win, reward points.
