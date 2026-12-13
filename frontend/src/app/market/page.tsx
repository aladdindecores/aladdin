import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { renderMarketplace } from "./_render";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Marketplace | Aladdin",
  robots: { index: false, follow: false },
};

/**
 * `/market`: the Marketplace home. The words, the type and the brands of a search belong in the path (`/market/search?q=`,
 * `/market/<type>`, `/market/<brand>`); the old query forms `?q=`, `?type=`, `?brand=` and `?category=` are not addresses
 * any more and answer 404 instead of moving anywhere.
 */
export default async function MarketplaceHomePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  if (["q", "type", "brand", "category"].some((key) => key in sp)) notFound();
  return renderMarketplace({ searchParams: Promise.resolve(sp) });
}
