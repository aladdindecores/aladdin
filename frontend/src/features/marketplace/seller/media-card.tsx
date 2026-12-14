"use client";

import { PdfIcon } from "./pdf-icon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CloudUpload, Image as ImageGlyph, Layers, Play } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import { imageHintBytes, loadMediaLimitHints, pdfHintBytes, videoHintBytes } from "@/lib/media/limits-client";
import css from "./product-media.module.css";

/** A product-form section with an icon in its header: the frame of the images card and of the PDF card. */
export function MediaCard({ icon, title, hint, children, id, aside }: { icon: ReactNode; title: string; hint?: string; children: ReactNode; id?: string; /** Shown at the far end of the header (the tabs). */ aside?: ReactNode }) {
  return (
    <section id={id} className={cn(css.card, "flex flex-col gap-md rounded-hero p-md tablet:p-lg")}>
      <header className="flex items-center gap-3">
        <span aria-hidden="true" className={cn(css.iconBox, "grid h-12 w-12 shrink-0 place-items-center rounded-lg")}>{icon}</span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-title font-semibold">{title}</h2>
          {hint ? <p className={cn(css.muted, "text-label")}>{hint}</p> : null}
        </div>
        {aside ? <div className="ms-auto">{aside}</div> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * The drop area of a media card: art, a title, the two ways to add (from the device, from the gallery) and a
 * line of limits. It only reports the chosen files; the caller owns the rules and the uploading.
 */
export function MediaDropzone({
  kind,
  accept,
  multiple = false,
  disabled = false,
  galleryDisabled = false,
  onFiles,
  onGallery,
  children,
}: {
  kind: "image" | "pdf";
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  galleryDisabled?: boolean;
  onFiles: (files: FileList | File[]) => void;
  onGallery: () => void;
  /** Limits and slot counters shown under the buttons. */
  children?: ReactNode;
}) {
  const { locale } = useI18n();
  const tx = (a: string, e: string) => (locale === "ar" ? a : e);
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const button = "inline-flex items-center gap-2 rounded-pill px-6 py-2.5 text-body font-semibold transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50";

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); if (!disabled && e.dataTransfer.files.length) onFiles(e.dataTransfer.files); }}
      className={cn(css.drop, dragging && css.dropActive, "flex flex-col items-center justify-center gap-3 rounded-hero px-md py-lg text-center")}
    >
      {kind === "pdf" ? (
        <PdfIcon className="h-20 w-[4.5rem]" />
      ) : (
        <span aria-hidden="true" className="relative h-20 w-24">
          <span className={cn(css.art, "absolute start-0 top-2 grid h-16 w-16 -rotate-6 place-items-center rounded-md")}><ImageGlyph size={30} /></span>
          <span className={cn(css.art, "absolute end-0 top-0 grid h-16 w-16 rotate-6 place-items-center rounded-md")}><Play size={28} /></span>
        </span>
      )}
      <p className="text-title font-semibold">
        {kind === "pdf" ? tx("اسحب وأفلت ملف PDF هنا", "Drag and drop a PDF here") : tx("اسحب وأفلت الصور والفيديوهات هنا", "Drag and drop images and videos here")}
      </p>
      <p className={cn(css.muted, "text-body")}>{kind === "pdf" ? tx("أو اختر ملفًا من جهازك", "or choose a file from your device") : tx("أو اختر الملفات من جهازك", "or choose files from your device")}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button type="button" disabled={disabled} onClick={() => input.current?.click()} className={cn(css.primary, button)}>
          <CloudUpload size={18} aria-hidden="true" />
          {kind === "pdf" ? tx("رفع ملف PDF", "Upload a PDF") : tx("رفع من الجهاز", "Upload from device")}
        </button>
        <button type="button" disabled={disabled || galleryDisabled} onClick={onGallery} className={cn(css.outline, button)}>
          <Layers size={18} aria-hidden="true" />
          {kind === "pdf" ? tx("اختر من معرض ملفات PDF", "Choose from the PDF gallery") : tx("اختر من معرض الوسائط", "Choose from the media gallery")}
        </button>
      </div>
      {children}
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          if (e.target.files?.length) onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** The tabs of the media card: images and videos, each with its count. */
export function MediaTabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count: number; icon: ReactNode }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-2">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(value === tab.id ? css.tabOn : css.tab, "inline-flex items-center gap-2 rounded-pill px-4 py-2 text-label font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
        >
          {tab.icon}
          <span>{tab.label}</span>
          <span dir="ltr" className="tabular-nums">({tab.count})</span>
        </button>
      ))}
    </div>
  );
}

/** The box beside the drop area: "added files (n)" with whatever the caller lists inside it. */
export function MediaListBox({ title, count, action, children }: { title: string; count: number; action?: ReactNode; children: ReactNode }) {
  return (
    <div className={cn(css.listBox, "flex min-w-0 flex-col gap-3 rounded-hero p-md")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-semibold">{title} <span dir="ltr" className="tabular-nums">({count})</span></h3>
        {action}
      </div>
      {children}
    </div>
  );
}

/** The limits line under the buttons of a drop area: accepted types and the largest file of each kind, from the stored limits. */
export function MediaChips({ kind, videos = true }: { kind: "image" | "pdf"; /** Also list the video limit (images and videos can be added together). */ videos?: boolean }) {
  const { locale } = useI18n();
  const tx = (a: string, e: string) => (locale === "ar" ? a : e);
  const [mb, setMb] = useState<{ file: number; video: number } | null>(null);
  useEffect(() => {
    let live = true;
    void loadMediaLimitHints().then(() => {
      if (live) setMb({ file: Math.round((kind === "pdf" ? pdfHintBytes("marketplace") : imageHintBytes("marketplace")) / 1048576), video: Math.round(videoHintBytes("product") / 1048576) });
    });
    return () => { live = false; };
  }, [kind]);
  const upTo = (n: number | undefined) => (n ? `${n} MB` : "");
  const chips: [string, string, string][] = kind === "pdf"
    ? [[tx("الملفات", "Files"), "PDF", upTo(mb?.file)]]
    : [
        [tx("الصور", "Images"), "JPG, PNG, WEBP", upTo(mb?.file)],
        ...(videos ? [[tx("الفيديوهات", "Videos"), "MP4, MOV", upTo(mb?.video)] as [string, string, string]] : []),
      ];
  return (
    <ul className="mt-1 flex flex-wrap items-center justify-center text-label">
      {chips.map(([name, value, limit]) => (
        <li key={name} className={cn(css.chip, "flex items-center gap-1.5 px-3")}>
          <span className={css.muted}>{name}:</span>
          <span className="font-semibold" dir="ltr">{value}</span>
          {limit ? <span className={css.muted}>· {tx("حتى", "up to")} <span dir="ltr">{limit}</span></span> : null}
        </li>
      ))}
    </ul>
  );
}
