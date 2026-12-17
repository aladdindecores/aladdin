import { getPageContext } from "@/server/queries/page-context";
import { getMessages, createTranslator } from "@/lib/i18n/translate";
import {
  listProfessionals,
  professionalCount,
  professionalRatings,
  TECHNICIAN_PERSONAS,
  CONSULTANT_PERSONAS,
  type PersonaType,
} from "@/server/queries/directory";
import { PageHeader } from "@/components/ui/workspace-layout";
import { TabLinks } from "@/components/ui/stat-tiles";
import { TechniciansDirectory, type TechnicianRow } from "@/features/directory/technicians-directory";
import { tradeLabel } from "@/lib/i18n/trade-label";
import { installerLocationLabel } from "@/lib/installer/opportunity-location";
import { WrenchIcon } from "@/components/ui/icons";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

/** Trades tab lists the on-site trades; the consultants tab lists engineers/designers. */
function personasFor(group: string): PersonaType[] {
  return group === "consultants" ? CONSULTANT_PERSONAS : TECHNICIAN_PERSONAS;
}

/**
 * Technicians (الصنايعية) - EVERY listed on-site tradesperson on Aladdin (the consultants tab: every listed engineer / designer),
 * as a filterable directory: search, region, specialty, rating, experience, availability, sort and pages.
 *
 * What a row shows is only what the public directory and the review records really hold: the name, the one-line trade, the
 * summary, the years of experience, whether they said they are available, where they work, and the stars and number of reviews
 * organizations wrote about finished work (none for someone nobody reviewed). "Contact now" opens WhatsApp only for a
 * professional who chose to show it to businesses, read on click through the viewer's workspace; the number is never sent to
 * the page. A showroom cannot add a technician here either - a person is their own account, never a row in somebody else's
 * address book.
 */
export default async function TechniciansPage({ searchParams }: { searchParams: Promise<{ group?: string }> }) {
  const b2b = await moduleBase();
  const ctx = await getPageContext();
  if (!ctx) return null;
  const { supabase, locale } = ctx;
  const m = getMessages(locale);
  const t = createTranslator(locale);
  const sp = await searchParams;

  const group = sp.group === "consultants" ? "consultants" : "";
  const consultants = group === "consultants";

  const [profiles, tradeCount, consultantCount] = await Promise.all([
    listProfessionals(supabase, { personas: personasFor(group), all: true }),
    professionalCount(supabase, TECHNICIAN_PERSONAS),
    professionalCount(supabase, CONSULTANT_PERSONAS),
  ]);
  const ratings = await professionalRatings(supabase, profiles.map((p) => p.id).filter((id): id is string => !!id));

  const rows: TechnicianRow[] = profiles.flatMap((p) => {
    if (!p.id) return [];
    const trade = p.primary_trade_key ?? null;
    const areas = p.service_areas ?? [];
    return [{
      id: p.id,
      name: p.display_name ?? "—",
      headline: p.headline,
      bio: p.bio,
      trade,
      tradeLabel: trade ? tradeLabel(t, trade) : p.specialization,
      years: p.years_experience,
      available: p.available_for_work === true,
      areas,
      areaLabels: areas.map((key) => installerLocationLabel({ governorate: key, city: null }, locale) ?? key),
      rating: ratings.get(p.id) ?? null,
    }];
  });

  return (
    <div className="flex flex-col gap-lg pb-16 tablet:pb-0">
      <PageHeader
        locale={locale}
        Icon={WrenchIcon}
        title={m.technicians.title}
        subtitle={consultants ? m.technicians.consultantsSubtitle : m.technicians.subtitle}
        count={rows.length}
      />
      <TabLinks
        locale={locale}
        basePath={`${b2b}/technicians`}
        param="group"
        current={group}
        label={m.technicians.title}
        tabs={[
          { value: "", label: m.technicians.tab.trades, count: tradeCount },
          { value: "consultants", label: m.technicians.tab.consultants, count: consultantCount },
        ]}
      />
      <TechniciansDirectory rows={rows} locale={locale === "ar" ? "ar" : "en"} basePath={`${b2b}/technicians`} />
      <p className="text-label text-fg-muted">{m.technicians.contactNote}</p>
    </div>
  );
}
