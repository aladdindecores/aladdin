"use client";

import type { HTMLAttributes } from "react";
import { Play, Trash2 } from "lucide-react";
import { cn } from "@/lib/ui/cn";
import { useI18n } from "@/lib/i18n/context";
import { recalledVideoFrame } from "@/features/video/video-frame";
import css from "./product-media.module.css";

/** The product's video as a tile of the same grid as its images (a video is shown, never played, while arranging). */
export function VideoTile({ id, poster, title, onRemove, disabled, liProps, dragging }: { id: string; poster?: string | null; title?: string; onRemove: () => void; disabled?: boolean; liProps?: HTMLAttributes<HTMLLIElement>; dragging?: boolean }) {
  const { t, locale } = useI18n();
  const src = poster ?? recalledVideoFrame(id);
  return (
    <li {...liProps} className={cn(css.tile, "flex flex-col overflow-hidden rounded-lg", liProps && "cursor-grab", dragging && css.tileDrag)} data-testid="product-video-tile">
      <div className={cn(css.tileThumb, "relative aspect-[3/4] w-full overflow-hidden")}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- a poster or a frame taken in this browser
          <img src={src} alt={title ?? ""} className="h-full w-full object-cover" />
        ) : null}
        <span className="absolute inset-0 grid place-items-center"><span className={cn(css.tileState, "grid h-10 w-10 place-items-center rounded-pill")}><Play size={18} aria-hidden="true" /></span></span>
        <button type="button" onClick={onRemove} disabled={disabled} aria-label={t("marketplaceSeller.image.remove")} title={t("marketplaceSeller.image.remove")} className={cn(css.tileDel, "absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-md disabled:opacity-50")}>
          <Trash2 size={14} aria-hidden="true" />
        </button>
        <span className={cn(css.badge, "absolute start-2 bottom-2 rounded-pill px-2 py-0.5 text-label font-semibold")}>{locale === "ar" ? "فيديو" : "Video"}</span>
      </div>
    </li>
  );
}
