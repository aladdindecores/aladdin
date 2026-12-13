import Image from "next/image";
import Link from "next/link";
import { Card, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { Button, ButtonLink, Input } from "@/components/ui/controls";
import { ArrowUpRightIcon, HeartIcon, LayersIcon, SearchIcon, SparklesIcon } from "@/components/ui/icons";
import { CompletionBanner } from "@/features/profile/completion-banner";
import { PersonalProductGrid } from "./products";
import { ProjectProgress } from "./projects";
import { loadPersonalProjects } from "@/server/queries/personal-projects";
import { loadPublicCatalogPage } from "@/server/queries/marketplace-public";
import { isMarketplacePreviewEnabled } from "@/lib/env";
import type { ProfileCompletion } from "@/server/queries/profile-identity";
import type { Locale } from "@/lib/i18n/locales";

const CATEGORIES = [
  { id: "ideas", ar: "أفكار وتصاميم", en: "Ideas & designs", arBody: "استلهم أفكارًا تناسب مساحتك", enBody: "Find ideas that suit your space" },
  { id: "products", ar: "المنتجات", en: "Products", arBody: "اكتشف تشكيلة واسعة للتشطيب والديكور", enBody: "Explore finishing and decor products" },
  { id: "technicians", ar: "الفنيون", en: "Technicians", arBody: "اعثر على فنيين موثوقين للتنفيذ والتركيب", enBody: "Find technicians for execution and installation" },
  { id: "engineers", ar: "المهندسون", en: "Engineers", arBody: "تواصل مع مهندسين لتصميم وإدارة مشروعك", enBody: "Connect with engineers to design your project" },
  { id: "showrooms", ar: "المعارض", en: "Showrooms", arBody: "اكتشف المعارض وشاهد المنتجات على الطبيعة", enBody: "See products in real showrooms" },
] as const;

/** The Personal account's home: the approved discovery layout. */
export async function PersonalMarketHome({ locale, completion }: {
  locale: Locale;
  completion: ProfileCompletion | null;
}) {
  const ar = locale === "ar";
  const projects = await loadPersonalProjects();
  // Same release gate as the Marketplace: nothing of the catalog is read while it is closed.
  const open = isMarketplacePreviewEnabled();
  const latest = open ? (await loadPublicCatalogPage({ sort: "newest", page: 1, limit: 5 }))?.items ?? [] : [];
  return (
    <div className="flex flex-col gap-lg">
      {completion && (
        <CompletionBanner
          percent={completion.percent}
          ar={ar}
          title={ar ? "أكمل ملفك ليسهل التواصل معك" : "Complete your profile so others can reach you"}
          body={ar ? "أضف صورتك ورقم موبايلك وأكّد اسمك." : "Add your photo and phone number, and confirm your name."}
          href="/settings/profile"
        />
      )}

      <section className="engineer-hero relative isolate overflow-hidden rounded-lg">
        {/* The photograph keeps its navy half under the text in both directions. */}
        <Image src="/assets/personal/hero.webp" alt="" fill priority sizes="(min-width: 1024px) 75vw, 100vw" className="object-cover object-left ltr:-scale-x-100" />
        <div className="relative flex min-h-64 max-w-xl flex-col justify-center gap-sm p-lg desktop:p-xl">
          <h1 className="text-headline">{ar ? "نفّذ مشروعك بكل سهولة" : "Bring your project to life"}</h1>
          <p className="text-body-lg leading-relaxed">
            {ar ? "ابحث عن أفكار، منتجات، فنيين، مهندسين، ومعارض مناسبة لمشروعك في مكان واحد." : "Find ideas, products, technicians, engineers and showrooms for your project in one place."}
          </p>
          <form action="/home/discover/products" className="mt-sm flex gap-2 text-fg">
            <label className="min-w-0 flex-1">
              <span className="sr-only">{ar ? "بحث" : "Search"}</span>
              <Input name="q" maxLength={100} placeholder={ar ? "ابحث عن منتجات…" : "Search products…"} />
            </label>
            <Button type="submit" variant="accent" aria-label={ar ? "بحث" : "Search"}>
              <SearchIcon size={18} />
            </Button>
          </form>
        </div>
      </section>

      <ul className="grid grid-cols-2 gap-md tablet:grid-cols-3 desktop:grid-cols-5">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <Link href={`/home/discover/${c.id}`} className="group block h-full overflow-hidden rounded-md border bg-surface transition-shadow hover:shadow-md">
              <Image src={`/assets/personal/${c.id}.webp`} alt="" width={360} height={270} className="aspect-[4/3] w-full object-cover" />
              <span className="flex flex-col gap-1 p-sm">
                <span className="text-body font-semibold text-fg">{ar ? c.ar : c.en}</span>
                <span className="text-label text-fg-secondary">{ar ? c.arBody : c.enBody}</span>
                <ArrowUpRightIcon size={16} className="mt-1 text-accent rtl:-scale-x-100" />
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="grid gap-md desktop:grid-cols-[3fr_2fr]">
        <Panel title={ar ? "مشاريعي" : "My projects"} Icon={LayersIcon} href="/home/discover/projects" ar={ar}>
          {projects.length ? (
            <ul className="flex flex-col gap-md">
              {projects.slice(0, 2).map((p) => (
                <li key={p.id}><ProjectProgress project={p} ar={ar} /></li>
              ))}
            </ul>
          ) : (
            <StatePanel
              title={ar ? "لا توجد مشاريع بعد" : "No projects yet"}
              body={ar ? "أنشئ مشروعك وتابع مراحله." : "Create your project and follow its stages."}
              action={<ButtonLink href="/home/discover/projects" variant="accent" size="sm">{ar ? "مشروع جديد" : "New project"}</ButtonLink>}
            />
          )}
        </Panel>
        <Panel title={ar ? "المفضلة" : "Favorites"} Icon={HeartIcon} href="/home/discover/favorites" ar={ar}>
          <p className="text-body text-fg-secondary">{ar ? "المنتجات اللي بتحفظها بالقلب بتتجمع هنا." : "Products you save with the heart are collected here."}</p>
        </Panel>
      </div>

      <div id="suggestions">
        <Panel title={ar ? "مقترحات لك" : "For you"} Icon={SparklesIcon} href="/home/discover/products" ar={ar}>
          {latest.length ? (
            <PersonalProductGrid items={latest} locale={locale} />
          ) : (
            <StatePanel
              title={open ? (ar ? "لا توجد منتجات بعد" : "No products yet") : ar ? "قريبًا" : "Coming soon"}
              body={ar ? "أحدث المنتجات ستظهر هنا." : "The newest products will appear here."}
            />
          )}
        </Panel>
      </div>

    </div>
  );
}

function Panel({ title, Icon, href, ar, children }: {
  title: string;
  Icon: typeof HeartIcon;
  href?: string;
  ar: boolean;
  children: React.ReactNode;
}) {
  return (
    <Card className="flex h-full flex-col gap-md">
      <SectionTitle
        action={href ? <ButtonLink href={href} variant="ghost" size="sm">{ar ? "عرض الكل" : "View all"}</ButtonLink> : undefined}
      >
        <span className="inline-flex items-center gap-2"><Icon size={18} />{title}</span>
      </SectionTitle>
      {children}
    </Card>
  );
}
