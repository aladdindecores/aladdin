import Image from "next/image";
import { Card, StatePanel } from "@/components/ui/primitives";
import { ButtonLink } from "@/components/ui/controls";
import { getServerSupabase } from "@/lib/supabase/server";
import type { Locale } from "@/lib/i18n/locales";

/** Published portfolio work, as ideas. The view itself returns only what its owners made public. */
export async function PersonalIdeas({ locale, search }: { locale: Locale; search?: string }) {
  const ar = locale === "ar";
  let query = (await getServerSupabase()).from("public_portfolio_items").select("id, profile_id, title, description").order("id").limit(24);
  const q = search?.trim().slice(0, 100).replace(/[%_]/g, "");
  if (q) query = query.ilike("title", `%${q}%`);
  const { data, error } = await query;
  if (error) throw error;
  const rows = (data ?? []).filter((p) => p.id && p.profile_id && p.title);
  if (rows.length === 0) {
    return <StatePanel title={ar ? "لا توجد أفكار بعد" : "No ideas yet"} body={ar ? "ستظهر هنا أعمال المهندسين والفنيين عند نشرها." : "Published work from engineers and technicians will appear here."} />;
  }
  return (
    <div className="grid gap-md tablet:grid-cols-2 desktop:grid-cols-4">
      {rows.map((p) => (
        <Card key={p.id} pad="sm" className="flex flex-col gap-2">
          <Image src={`/p/media/${p.id}`} alt={p.title!} width={400} height={260} unoptimized className="aspect-video w-full rounded-sm object-cover" />
          <h2 className="text-title"><bdi>{p.title}</bdi></h2>
          <p className="line-clamp-2 text-body text-fg-secondary"><bdi>{p.description}</bdi></p>
          <ButtonLink href={`/p/${p.profile_id}`} variant="ghost" size="sm">{ar ? "ملف صاحب العمل" : "Creator profile"}</ButtonLink>
        </Card>
      ))}
    </div>
  );
}
