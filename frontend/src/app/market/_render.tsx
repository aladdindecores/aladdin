import { getServerSupabase } from "@/lib/supabase/server";
import { MarketplaceImagesProvider } from "@/features/marketplace/live/image-urls";
import { marketplacePublicImageUrls } from "@/server/media/marketplace-public-images";
import { cookies } from "next/headers";
import { canonicalBrands } from "@/lib/marketplace/brand-slug";
import { LiveCatalog, type CatalogParams } from "@/features/marketplace/live/live-catalog";
import { loadMarketFrame } from "@/features/marketplace/home/market-frame";
import { MarketplaceShell } from "@/features/marketplace/marketplace-shell";
import { MarketplaceComingSoonPage } from "@/features/landing/marketplace/marketplace-coming-soon-page";
import { isMarketplaceDemoEnabled, isMarketplacePreviewEnabled } from "@/lib/env";
import { LOCALE_COOKIE, directionFor, resolveLocale } from "@/lib/i18n/config";
import { I18nProvider } from "@/lib/i18n/provider";
import { ClosedState } from "@/features/marketplace/live/closed-state";
import { placeFromParams } from "@/features/marketplace/live/delivery-model";
import { BuilderHeader, BuilderHome } from "@/features/marketplace/home/builder-preview";
import { MarketplaceHome } from "@/features/marketplace/home/marketplace-home";
import { DEFAULT_MARKETPLACE_HOME } from "@/features/marketplace/home/marketplace-sections";
import { CategoryPage } from "@/features/marketplace/home/category-page";
import { marketplaceImageSrc } from "@/lib/storage/marketplace-images";
import { MarketHeader } from "@/features/marketplace/home/market-header";
import { MarketFooter } from "@/features/marketplace/home/market-footer";
import { bukra, hurme } from "@/features/landing/brand/landing-brand-fonts";
import frame from "@/features/marketplace/home/market-frame.module.css";
import { headerCategories, loadMarketplaceHomeContent, loadMarketplaceHomeData } from "@/server/queries/marketplace-home";
import { PUBLIC_SORTS, loadPublicCatalogPage, loadPublicFacets, type PublicSort } from "@/server/queries/marketplace-public";

const KEY = /^[a-z0-9_]{1,64}$/;

function price(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,9}(\.\d{1,2})?$/.test(raw)) return null;
  return Number(raw);
}

const DAY_CHOICES = [2, 3, 5, 7];
function days(raw: string | undefined): number | null {
  const n = Number.parseInt(raw ?? "", 10);
  return DAY_CHOICES.includes(n) ? n : null;
}

/** `f.<attribute>=a,b` → { attribute: [a, b] }, keys and values validated, bounded. */
function attrs(sp: Record<string, string | undefined>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (!k.startsWith("f.") || !v) continue;
    const key = k.slice(2);
    if (!KEY.test(key) || Object.keys(out).length >= 12) continue;
    const opts = v.split(",").filter((o) => KEY.test(o)).slice(0, 30);
    if (opts.length) out[key] = [...new Set(opts)];
  }
  return out;
}

/**
 * The catalogue renderer shared by `/market`, `/market/search`, `/market/<type>` and `/market/<brand>`. Public Marketplace catalog — REAL data only (Migrations 09/10 public RPCs):
 * published products of approved sellers, server-side search, filters, facets
 * and pagination. No sample products and no purchase. Unless
 * NEXT_PUBLIC_MARKETPLACE_PREVIEW="true" it serves the "coming soon" page and
 * reads nothing, so an environment exposes no catalog until the flag is set on purpose.
 */
export async function renderMarketplace({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (!isMarketplacePreviewEnabled()) return MarketplaceComingSoonPage();
  const sp = await searchParams;
  const params: CatalogParams = {
    category: KEY.test(sp.category ?? "") ? sp.category! : "",
    type: KEY.test(sp.type ?? "") ? sp.type! : "",
    q: (sp.q ?? "").trim().slice(0, 100),
    sort: (PUBLIC_SORTS as readonly string[]).includes(sp.sort ?? "") ? (sp.sort as PublicSort) : "newest",
    page: Math.min(10000, Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1)),
    priceMin: price(sp.pmin),
    priceMax: price(sp.pmax),
    freeShipping: sp.free === "1",
    maxDays: days(sp.days),
    place: placeFromParams(sp.gov, sp.area),
    attrs: attrs(sp),
    brands: canonicalBrands((sp.brand ?? "").split(",")),
  };
  const [page, facets] = await Promise.all([
    loadPublicCatalogPage({ ...params, query: params.q }),
    loadPublicFacets(params.type || null),
  ]);
  const store = await cookies();
  const locale = resolveLocale(store.get(LOCALE_COOKIE)?.value);
  const dir = directionFor(locale);
  // The storefront home is the unfiltered first page; any search, filter, sort or page change is the catalog.
  const isHome = !params.q && !params.type && !params.category && !params.freeShipping && params.maxDays === null && params.place === null && params.priceMin === null && params.priceMax === null && params.page === 1 && params.sort === "newest" && Object.keys(params.attrs).length === 0 && params.brands.length === 0;
  const demo = isMarketplaceDemoEnabled();
  // On the market home the logo leads out to the landing page; everywhere else in the market it leads back here.
  const logoHref = isHome ? "/" : "/market";
  const anyPublished = facets.categories.some((c) => c.count > 0);
  // `?draft=1` previews the saved Admin draft; anyone without the permission sees the normal page.
  const wantsBuilder = sp.builder === "1";
  const site = await loadMarketplaceHomeContent(demo, wantsBuilder || sp.draft === "1");
  // `?builder=1` is the live preview inside the Admin page builder.
  const builder = wantsBuilder && Boolean(site.mayPreview);
  const showHome = isHome && page?.open !== false && (demo || anyPublished || site.source !== "shipped" || builder);
  const home = showHome ? await loadMarketplaceHomeData(facets, (page?.items ?? []).slice(0, 8), demo, site) : null;
  // A product type has its own page around the catalog list. A search is only the list.
  const typePage = !home && Boolean(params.type) && !params.q && page?.open !== false;
  // the unfiltered first page is already the newest list of the type
  const unfiltered = !params.category && !params.freeShipping && params.maxDays === null && params.place === null && params.priceMin === null && params.priceMax === null && params.page === 1 && params.sort === "newest" && Object.keys(params.attrs).length === 0 && params.brands.length === 0;
  const [newestOfType, newestOfAll] = typePage
    ? await Promise.all([unfiltered ? page : loadPublicCatalogPage({ type: params.type, sort: "newest", page: 1 }), loadPublicCatalogPage({ sort: "newest", page: 1 })])
    : [null, null];
  const typeItems = newestOfType?.items ?? [];
  const otherItems = (newestOfAll?.items ?? []).filter((item) => item.product_type_key !== params.type).slice(0, 8);
  const images = await marketplacePublicImageUrls(await getServerSupabase(), [...(page?.items ?? []), ...(home?.cards ?? []), ...typeItems, ...otherItems].flatMap((item) => [item.image_id, ...(item.image_ids ?? [])]));
  if (page?.open === false) {
    return (
      <I18nProvider locale={locale} dir={dir}>
        <MarketplaceShell {...(await loadMarketFrame(locale, { logoHref }))}>
          <ClosedState locale={locale} />
        </MarketplaceShell>
      </I18nProvider>
    );
  }
  const categories = home?.categories ?? headerCategories(facets);
  const typeCategory = typePage ? categories.find((c) => c.key === params.type) : undefined;
  // Search, filters, sorting and later pages: the results list, with the inner pages' surfaces and actions.
  const results = !typeCategory && !home;
  // The sample campaign (and its deals strip) belongs to the home only: every other page is the same in every environment.
  const shownContent = !home && demo && site.source === "shipped" ? DEFAULT_MARKETPLACE_HOME : site.content;
  const dealsBar = shownContent.dealsBar;
  const Header = builder ? BuilderHeader : MarketHeader;
  const Home = builder ? BuilderHome : MarketplaceHome;
  return (
    <I18nProvider locale={locale} dir={dir}>
      <MarketplaceShell
        className={`${frame.ds} ${results ? frame.inner : ""} ${hurme.variable} ${bukra.variable}`}
        header={<Header logoHref={logoHref} locale={locale} q={params.q} categories={categories} activeType={params.type} dealsBar={dealsBar} dealsBarStyle={shownContent.dealsBarStyle} menus drawer={Boolean(typeCategory)} />}
        footer={<MarketFooter locale={locale} categories={categories} logoHref={logoHref} />}
      >
        <MarketplaceImagesProvider images={images}>
          <div id="catalog">
            {typeCategory ? (
              <CategoryPage locale={locale} category={typeCategory} categories={categories} facets={facets} items={typeItems} others={otherItems} imageSrc={(id) => marketplaceImageSrc(images, id, "card")}>
                <LiveCatalog bare heading={false} locale={locale} dir={dir} params={params} page={page} facets={facets} />
              </CategoryPage>
            ) : home ? (
              <Home locale={locale} content={home.content} categories={home.categories} recentSample={home.recentSample} newest={home.newest} rows={home.rows} flashItems={home.flashItems} showrooms={home.showrooms} demo={home.demo} />
            ) : (
              <LiveCatalog bare locale={locale} dir={dir} params={params} page={page} facets={facets} />
            )}
          </div>
        </MarketplaceImagesProvider>
      </MarketplaceShell>
    </I18nProvider>
  );
}
