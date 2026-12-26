"use client";

import { AngleIcon, CaretLeftIcon, CaretRightIcon, DoorIcon, GridFourIcon, ImageIcon, LockKeyIcon, PackageIcon, PaintRollerIcon, RowsIcon, RulerIcon, ScrollIcon, StackIcon, WallIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRef, useState, type ComponentType } from "react";
import type { Locale } from "../marketplace-types";
import { label, type HomeCategory, type MenuColumn } from "./home-types";
import { CorniceIcon, CurtainIcon, MarbleSwatchIcon, SkirtingIcon, WoodSwatchIcon } from "./market-icons";
import styles from "./market-frame.module.css";

const copy = {
  ar: { categories: "الأقسام", prev: "أقسام سابقة", next: "أقسام تانية" },
  en: { categories: "Categories", prev: "Previous categories", next: "More categories" },
} as const;

/** One glyph per product type; a type without one shows the package. */
export const TYPE_ICONS: Record<string, ComponentType<{ size?: number; "aria-hidden"?: "true" }>> = {
  wallpaper: ScrollIcon,
  wood_alternative: WoodSwatchIcon,
  marble_alternative: MarbleSwatchIcon,
  sheeboard: StackIcon,
  cornice: CorniceIcon,
  corner_trim: AngleIcon,
  wall_panel: WallIcon,
  skirting: SkirtingIcon,
  interior_door: DoorIcon,
  armored_door: LockKeyIcon,
  vinyl_flooring: GridFourIcon,
  spc_flooring: RowsIcon,
  hdf_flooring: RulerIcon,
  curtain: CurtainIcon,
  poster: ImageIcon,
  paint: PaintRollerIcon,
};

/** The one category strip of the site (Marketplace header and Landing page): every product type between two arrows. */
export function CategoryBar({ locale, categories, activeType = "", menus }: { locale: Locale; categories: HomeCategory[]; activeType?: string; /** a hover panel per category, read when the category is first pointed at or focused */ menus?: boolean }) {
  const t = copy[locale];
  const bar = useRef<HTMLElement>(null);
  const [panels, setPanels] = useState<Record<string, MenuColumn[]>>({});
  const asked = useRef(new Set<string>());
  const open = async (key: string) => {
    if (!menus || asked.current.has(key)) return;
    asked.current.add(key);
    try {
      const res = await fetch(`/api/market/category-menu?type=${encodeURIComponent(key)}`);
      if (!res.ok) throw new Error(String(res.status));
      const { columns } = (await res.json()) as { columns: MenuColumn[] };
      setPanels((was) => ({ ...was, [key]: columns }));
    } catch {
      // the link still works without its panel; the next hover asks again
      asked.current.delete(key);
    }
  };
  // `forward` follows the reading direction, so the same call works right to left.
  const slide = (forward: boolean) => bar.current?.scrollBy({ left: (forward ? 1 : -1) * (locale === "ar" ? -1 : 1) * bar.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <div className={styles.barRow}>
      <button type="button" className={styles.barArrow} aria-label={t.prev} onClick={() => slide(false)}><CaretLeftIcon size={16} className={styles.flip} aria-hidden="true" /></button>
      <nav ref={bar} className={styles.categories} aria-label={t.categories}>
        {categories.map((c) => {
          const TypeIcon = TYPE_ICONS[c.key] ?? PackageIcon;
          const on = activeType === c.key;
          return (
            // Escape, or choosing a link, drops focus so the panel (opened by hover or focus) closes.
            <div key={c.key} className={styles.navItem} onPointerEnter={() => void open(c.key)} onFocus={() => void open(c.key)} onKeyDown={(e) => { if (e.key === "Escape") (document.activeElement as HTMLElement | null)?.blur(); }} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
              <Link href={c.href} className={styles.category} aria-current={on ? "page" : undefined}>
                <TypeIcon size={24} aria-hidden="true" />
                {label(c.label, locale)}
              </Link>
              {panels[c.key] ? (
                <div className={styles.mega}>
                  <div className={styles.megaColumns}>
                    {panels[c.key]!.map((column) => (
                      <section key={column.title.en}>
                        <p>{label(column.title, locale)}</p>
                        <ul>{column.links.map((link) => <li key={link.href}><Link href={link.href}>{label(link.label, locale)}</Link></li>)}</ul>
                      </section>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          );
        })}
      </nav>
      <button type="button" className={styles.barArrow} aria-label={t.next} onClick={() => slide(true)}><CaretRightIcon size={16} className={styles.flip} aria-hidden="true" /></button>
      </div>
  );
}
