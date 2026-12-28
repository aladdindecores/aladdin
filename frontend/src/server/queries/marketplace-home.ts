import "server-only";
import { byOwnerOrder, LISTED_TYPES } from "@/features/marketplace/home/category-order";
import { withOverrides, type CategoryOverrides } from "@/features/marketplace/home/market-chrome";
import { toHomeCard, type HomeCategory, type HomeRow, type MarketplaceHomeData as HomeView } from "@/features/marketplace/home/home-types";
import { DEFAULT_MARKETPLACE_HOME, type MarketplaceHomeContent } from "@/features/marketplace/home/marketplace-sections";
import type { Facets, PublicCard } from "@/features/marketplace/live/public-contract";
import { typeCover } from "@/features/marketplace/live/type-covers";
import { toMarketplaceHome } from "@/lib/site-content/marketplace-home";
import { getServerSupabase } from "@/lib/supabase/server";
import { loadPublicCatalogPage } from "./marketplace-public";

const ROWS = 3;
const ROW_SIZE = 8;

/** `shipped` = nothing is published (or it cannot be read), so the design built into the application applies. */
export type HomeContentSource = "shipped" | "published" | "draft";
export type SiteHomeContent = { content: MarketplaceHomeContent; source: HomeContentSource; /** a draft was asked for and this reader may see it */ mayPreview?: boolean };

/**
 * The one place the home content comes from: the published Admin page, else the shipped design. `draft` previews the saved draft; the database returns it only to an admin who may see pages.
 */
export async function loadMarketplaceHomeContent(draft = false): Promise<SiteHomeContent> {
  const supabase = await getServerSupabase();
  let mayPreview = false;
  if (draft) {
    const { data, error } = await supabase.rpc("admin_site_page", { p_key: "marketplace_home" });
    mayPreview = !error;
    const content = error ? null : toMarketplaceHome((data as { draft?: unknown } | null)?.draft);
    if (content) return { content, source: "draft", mayPreview };
  }
  const { data, error } = await supabase.rpc("site_published_page", { p_key: "marketplace_home" });
  const published = error ? null : toMarketplaceHome((data as { content?: unknown } | null)?.content);
  if (published) return { content: published, source: "published", mayPreview };
  return { content: DEFAULT_MARKETPLACE_HOME, source: "shipped", mayPreview };
}

/** The catalog's product types, as the header bar, the category tiles and the footer list them. */
export function headerCategories(facets: Facets, overrides?: CategoryOverrides): HomeCategory[] {
  const published = facets.categories.flatMap((c) => c.types);
  const listed = new Set(LISTED_TYPES.map((t) => t.key));
  return withOverrides(byOwnerOrder([...LISTED_TYPES.map((t) => published.find((p) => p.key === t.key) ?? t), ...published.filter((p) => !listed.has(p.key))]).map((ty) => ({
    key: ty.key,
    label: { ar: ty.name_ar || ty.name_en, en: ty.name_en || ty.name_ar },
    href: `/market/${ty.key}`,
    image: typeCover(ty.key),
  })), overrides);
}

export type MarketplaceHomeData = HomeView & { cards: PublicCard[] };

/**
 * Everything on the home that comes from the real catalog; every read degrades to an empty section.
 */
export async function loadMarketplaceHomeData(facets: Facets, newest: PublicCard[], site?: SiteHomeContent): Promise<MarketplaceHomeData> {
  const { content } = site ?? (await loadMarketplaceHomeContent());
  const top = facets.categories.filter((c) => c.count > 0).slice(0, ROWS);
  const flashKey = content.flash?.categoryKey;
  const [rowPages, flashPage] = await Promise.all([
    Promise.all(top.map((c) => loadPublicCatalogPage({ category: c.key, sort: "newest", page: 1, limit: ROW_SIZE }))),
    flashKey ? loadPublicCatalogPage({ category: flashKey, sort: "newest", page: 1, limit: ROW_SIZE }) : Promise.resolve(null),
  ]);
  const rows: HomeRow[] = top.flatMap((c, i) => {
    const items = rowPages[i]?.items ?? [];
    return items.length > 0 ? [{ category: { key: c.key, name_ar: c.name_ar, name_en: c.name_en }, items }] : [];
  });
  const flashCards = flashPage?.items ?? [];
  const cards = [...newest, ...rows.flatMap((r) => r.items), ...flashCards];
  const seen = new Map<string, string>();
  for (const card of cards) if (card.seller_official && card.seller_slug && !seen.has(card.seller_slug)) seen.set(card.seller_slug, card.seller_name);
  return {
    content,
    categories: headerCategories(facets, content.categories),
    newest,
    rows,
    flashItems: flashCards.map(toHomeCard),
    showrooms: [...seen].slice(0, 12).map(([slug, name]) => ({ slug, name })),
    cards,
  };
}
