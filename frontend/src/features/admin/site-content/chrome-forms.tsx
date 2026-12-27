"use client";

/** The Marketplace frame in the page builder: names and pictures of the categories, and the footer. */
import { useState } from "react";
import { Button, Select } from "@/components/ui/controls";
import { Card, SectionTitle } from "@/components/ui/primitives";
import { DEFAULT_MARKET_FOOTER } from "@/features/marketplace/home/market-chrome";
import type { HomeCategory } from "@/features/marketplace/home/home-types";
import { useI18n } from "@/lib/i18n/context";
import type { PageContent } from "@/lib/site-content/schema";
import { ContentField } from "./fields";
import { setCategory } from "./sections";

type Props = { content: PageContent; edit: (next: PageContent, key?: string) => void; canManage: boolean; types: HomeCategory[] };

export function ChromeForms({ content, edit, canManage, types }: Props) {
  const { t, locale } = useI18n();
  const [picked, setPicked] = useState(types[0]?.key ?? "");
  const type = types.find((c) => c.key === picked);
  const override = content.categories?.[picked];
  const footer = content.footer ?? DEFAULT_MARKET_FOOTER;
  const image = override?.image ?? type?.image ?? "";
  return (
    <div className="grid gap-md lg:grid-cols-2" data-testid="site-chrome">
      <Card className="self-start">
        <SectionTitle>{t("siteContent.chrome.categories")}</SectionTitle>
        <div className="mt-sm flex flex-col gap-md">
          <p className="text-label text-fg-muted">{t("siteContent.chrome.categoriesHint")}</p>
          <Select aria-label={t("siteContent.chrome.categories")} value={picked} onChange={(e) => setPicked(e.target.value)}>
            {types.map((c) => <option key={c.key} value={c.key}>{locale === "ar" ? c.label.ar : c.label.en}</option>)}
          </Select>
          {type ? (
            <>
              <ContentField key={`${picked}:name`} name="title" value={override?.name ?? { ar: "", en: "" }} categories={[]} disabled={!canManage} onChange={(name) => edit(setCategory(content, picked, { name: name as { ar: string; en: string } }), `categories:${picked}:name`)} />
              <ContentField key={`${picked}:image`} name="src" value={image} categories={[]} disabled={!canManage} onChange={(src) => edit(setCategory(content, picked, { image: src === type.image ? "" : String(src) }), `categories:${picked}:image`)} />
              {canManage && override ? (
                <Button size="sm" variant="outline" className="self-start" onClick={() => edit(setCategory(content, picked, { name: undefined, image: undefined }))}>{t("siteContent.chrome.reset")}</Button>
              ) : null}
            </>
          ) : null}
        </div>
      </Card>
      <Card className="self-start">
        <SectionTitle>{t("siteContent.chrome.footer")}</SectionTitle>
        <div className="mt-sm flex flex-col gap-md">
          <p className="text-label text-fg-muted">{t("siteContent.chrome.footerHint")}</p>
          {Object.entries(footer).map(([k, v]) => (
            <ContentField key={k} name={k} value={v} categories={[]} disabled={!canManage} onChange={(next) => edit({ ...content, footer: { ...footer, [k]: next } }, `footer:${k}`)} />
          ))}
          {canManage && content.footer ? (
            <Button size="sm" variant="outline" className="self-start" onClick={() => { const next = { ...content }; delete next.footer; edit(next); }}>{t("siteContent.chrome.reset")}</Button>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
