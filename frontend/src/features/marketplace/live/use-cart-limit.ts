"use client";

import { useEffect } from "react";
import { rememberCartLimit, useLiveCart } from "./live-cart-store";

const asking = new Set<string>();

/**
 * Asks the database how many of a variant can be supplied (through the cart's own price check) once `wanted`
 * (the variant is in the cart) and the answer is not known yet; the cart store then caps "+" at that number.
 */
export function useCartLimit(slug: string, sku: string | null | undefined, wanted: boolean): number | null {
  const cart = useLiveCart();
  const known = sku ? cart.limitOf(slug, sku) : null;
  useEffect(() => {
    if (!sku || !wanted || known !== null) return;
    const key = `${slug}\u0000${sku}`;
    if (asking.has(key)) return;
    asking.add(key);
    // loaded when first needed, so a card that never shows a stepper never pulls the action in
    import("@/server/actions/marketplace-cart")
      .then(({ quoteMarketplaceCartAction }) => quoteMarketplaceCartAction([{ slug, sku }], null, null))
      .then((quote) => {
        const line = quote?.lines.find((l) => l.status === "ok" && l.sku === sku);
        if (line && line.status === "ok") rememberCartLimit(slug, sku, Number(line.available));
      })
      .catch(() => undefined)
      .finally(() => asking.delete(key));
  }, [slug, sku, wanted, known]);
  return known;
}
