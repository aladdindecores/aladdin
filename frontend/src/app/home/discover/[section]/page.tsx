import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Card, Badge, StatePanel } from "@/components/ui/primitives";
import { Button, ButtonLink, Input } from "@/components/ui/controls";
import { BuildingIcon, UserIcon } from "@/components/ui/icons";
import { PERSONAL_LINKS } from "@/features/personal/links";
import { PersonalProductGrid } from "@/features/personal/products";
import { PersonalIdeas } from "@/features/personal/ideas";
import { PersonalProjects } from "@/features/personal/projects";
import { WishlistPage } from "@/features/marketplace/live/wishlist-page";
import MarketplaceProviders from "@/app/market/layout";
import styles from "@/features/marketplace/marketplace-v2.module.css";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import { loadPublicCatalogPage } from "@/server/queries/marketplace-public";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { getServerSupabase } from "@/lib/supabase/server";
import { listOrganizations, listProfessionals } from "@/server/queries/directory";
import { getRegistrationState, hasAppAccess } from "@/server/queries/registration";
import { loadPersonalHome } from "@/server/queries/personal-home";

export const dynamic = "force-dynamic";

/** The Personal account's discovery pages. Messages have no data model for a person yet. */
export default async function PersonalDiscoverPage({ params, searchParams }: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ q?: string; error?: string }>;
}) {
  const state = await getRegistrationState();
  if (state === "unverified") redirect("/auth/sign-in");
  if (!hasAppAccess(state)) redirect("/onboarding");
  if ((await loadPersonalHome())?.variant !== "consumer") redirect("/home");

  const { section } = await params;
  const link = PERSONAL_LINKS.find((l) => l.href === `/home/discover/${section}`);
  if (!link) notFound();

  const { q } = await searchParams;
  const ar = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value) === "ar";
  const title = ar ? link.ar : link.en;
  const persona = section === "engineers" ? "engineer" : section === "technicians" ? "installer_technician" : null;

  const locale = ar ? "ar" : "en";
  const search = (
    <form className="flex gap-3">
      <label className="flex-1">
        <span className="sr-only">{ar ? "بحث" : "Search"}</span>
        <Input name="q" defaultValue={q} maxLength={100} placeholder={ar ? "ابحث بالاسم…" : "Search by name…"} />
      </label>
      <Button type="submit">{ar ? "بحث" : "Search"}</Button>
    </form>
  );

  if (section === "projects") {
    return (
      <div className="flex flex-col gap-lg">
        <h1 className="text-headline">{title}</h1>
        <PersonalProjects ar={ar} failed={(await searchParams).error === "1"} />
      </div>
    );
  }

  if (section === "products" && isMarketplacePreviewEnabled()) {
    const catalog = await loadPublicCatalogPage({ query: q, sort: "newest", page: 1 });
    return (
      <div className="flex flex-col gap-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-headline">{title}</h1>
          <ButtonLink href="/market" variant="outline" size="sm">{ar ? "كل السوق" : "Full marketplace"}</ButtonLink>
        </div>
        {search}
        {catalog?.items.length ? (
          <PersonalProductGrid items={catalog.items} locale={locale} />
        ) : (
          <StatePanel title={ar ? "لا توجد منتجات" : "No products"} body={ar ? "جرّب بحثًا مختلفًا أو ارجع لاحقًا." : "Try another search or come back later."} />
        )}
      </div>
    );
  }

  if (section === "ideas") {
    return (
      <div className="flex flex-col gap-lg">
        <h1 className="text-headline">{title}</h1>
        {search}
        <PersonalIdeas locale={locale} search={q} />
      </div>
    );
  }

  // The Marketplace wishlist is the Personal account's favorites: the same saved products.
  if (section === "favorites" && isMarketplacePreviewEnabled()) {
    return (
      // The wishlist is drawn for a light page, so it keeps a light surface in dark mode.
      <div className={`${styles.embedded} flex flex-col gap-lg rounded-lg bg-surface p-md`}>
        <MarketplaceProviders>
          <WishlistPage locale={locale} />
        </MarketplaceProviders>
      </div>
    );
  }

  if (section !== "showrooms" && !persona) {
    return (
      <div className="flex flex-col gap-lg">
        <h1 className="text-headline">{title}</h1>
        <StatePanel
          title={ar ? "قريبًا" : "Coming soon"}
          body={ar ? "هذا القسم قيد البناء." : "This section is being built."}
          action={<ButtonLink href="/home">{ar ? "العودة للرئيسية" : "Back to home"}</ButtonLink>}
        />
      </div>
    );
  }

  const supabase = await getServerSupabase();
  const cards = persona
    ? (await listProfessionals(supabase, { personas: [persona], search: q })).map((r) => ({
        id: r.id, name: r.display_name, line: r.headline || r.specialization, verified: false, href: `/p/${r.id}`, Icon: UserIcon,
      }))
    : (await listOrganizations(supabase, { types: ["showroom_dealer"], search: q })).map((r) => ({
        id: r.id, name: r.name, line: null, verified: Boolean(r.is_verified), href: null, Icon: BuildingIcon,
      }));

  return (
    <div className="flex flex-col gap-lg">
      <h1 className="text-headline">{title}</h1>
      {search}
      {cards.length === 0 ? (
        <StatePanel title={ar ? "لا توجد نتائج" : "No results"} body={ar ? "ستظهر النتائج هنا عندما تصبح متاحة." : "Results will appear here when available."} />
      ) : (
        <div className="grid gap-md tablet:grid-cols-2 desktop:grid-cols-4">
          {cards.map((c) => (
            <Card key={c.id} pad="sm" className="flex flex-col gap-2">
              <c.Icon size={32} />
              <h2 className="text-body font-medium"><bdi>{c.name}</bdi></h2>
              {c.line ? <p className="text-label text-fg-secondary"><bdi>{c.line}</bdi></p> : null}
              {c.verified ? <Badge tone="success">{ar ? "معرض موثق" : "Verified showroom"}</Badge> : null}
              {c.href ? <Link href={c.href} className="text-label font-medium text-accent hover:underline">{ar ? "الملف" : "Profile"}</Link> : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
