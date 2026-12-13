import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { renderMarketplace as MarketplacePage } from "../_render";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Marketplace | Aladdin",
  robots: { index: false, follow: false },
};

/** `/market/search?q=words`: the search results (as Noon's `/search/?q=`). Without words there is nothing to show. */
export default async function MarketplaceSearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  if (!(sp.q ?? "").trim()) redirect("/market");
  return MarketplacePage({ searchParams: Promise.resolve(sp) });
}
