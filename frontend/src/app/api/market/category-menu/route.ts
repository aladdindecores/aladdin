import { categoryMenu } from "@/features/marketplace/home/category-menu";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { loadPublicCatalogPage, loadPublicFacets } from "@/server/queries/marketplace-public";

/** The hover panel of one category, from the public catalog only (the same data its category page shows). */
export async function GET(request: Request) {
  const type = new URL(request.url).searchParams.get("type") ?? "";
  if (!isMarketplacePreviewEnabled() || !/^[a-z0-9_]{1,64}$/.test(type)) return new Response(null, { status: 404 });
  const [facets, page] = await Promise.all([loadPublicFacets(type), loadPublicCatalogPage({ type, sort: "newest", page: 1 })]);
  if (!page) return new Response(null, { status: 503 });
  return Response.json({ columns: categoryMenu(type, facets, page.items) });
}
