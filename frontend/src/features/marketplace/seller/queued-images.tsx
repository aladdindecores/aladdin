"use client";

import { cn } from "@/lib/ui/cn";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/controls";
import css from "./product-media.module.css";
import { MediaChips, MediaDropzone, MediaListBox } from "./media-card";
import { errorKey } from "./errors";
import { useFlip, blankDragImage } from "./use-flip";
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGES_PER_BATCH, imageFileProblem } from "./image-upload";

/**
 * Image picker for a product that does not exist yet (the "new product" page).
 * Files stay in the browser (local previews only — nothing is uploaded) until
 * the first save creates the product; the form then uploads them through the
 * same trusted workflow as the images panel. The first image is the cover.
 */
export function QueuedImages({ files, onChange, disabled, onGallery, galleryDisabled, extra, extraCount = 0, videoTile = null, videoCount = 0, onVideoFile, videoAccept = [] }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean; onGallery?: () => void; galleryDisabled?: boolean; /** Files already chosen from the gallery, listed with the others. */ extra?: ReactNode; extraCount?: number; /** The queued product video, as a tile of the same grid. */ videoTile?: ReactNode; videoCount?: number; /** A video dropped or chosen here (the form uploads it to the gallery). */ onVideoFile?: (file: File) => void; videoAccept?: string[] }) {
  const { t, locale } = useI18n();
  const [picked, setPicked] = useState<Set<File>>(new Set());
  const [message, setMessage] = useState<string | null>(null);

  const listRef = useRef<HTMLUListElement>(null);
  const previews = useMemo(() => files.map((f) => ({ file: f, url: URL.createObjectURL(f) })), [files]);
  useEffect(() => () => previews.forEach((p) => URL.revokeObjectURL(p.url)), [previews]);

  const add = (list: FileList | File[]) => {
    const next = [...files];
    const problems: string[] = [];
    for (const file of Array.from(list)) {
      if (file.type.startsWith("video/")) {
        if (onVideoFile) { onVideoFile(file); continue; }
        problems.push(`${file.name}: ${t("marketplaceSeller.image.videosSaveFirst")}`);
        continue;
      }
      const problem = imageFileProblem(file);
      // Per file: a refused file is listed and skipped, the others still join the queue.
      if (problem) {
        problems.push(`${file.name}: ${t(errorKey(problem))}`);
        continue;
      }
      if (next.length >= MAX_IMAGES_PER_BATCH) {
        problems.push(t("marketplaceSeller.image.queueFull", { count: MAX_IMAGES_PER_BATCH }));
        break;
      }
      if (!next.some((f) => f.name === file.name && f.size === file.size)) next.push(file);
    }
    setMessage(problems.length > 0 ? problems.join(" · ") : null);
    onChange(next);
  };

  useFlip(listRef, files.map((f) => `${f.name}-${f.size}`).join("|"));
  const hasList = files.length + extraCount + videoCount > 0;
  const [dragFile, setDragFile] = useState<File | null>(null);
  const lastMove = useRef(0);
  const dropOn = (target: File) => {
    if (!dragFile || dragFile === target) return;
    const now = Date.now();
    if (now - lastMove.current < 300) return;
    lastMove.current = now;
    const next = files.filter((f) => f !== dragFile);
    next.splice(files.indexOf(target), 0, dragFile);
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-md">
      <div className={cn("grid items-stretch gap-md", hasList && "desktop:grid-cols-2")}>
        {hasList ? <MediaListBox title={t("marketplaceSeller.image.added")} count={files.length + extraCount + videoCount} action={picked.size > 0 ? (
          <Button size="sm" variant="danger" disabled={disabled} onClick={() => { onChange(files.filter((f) => !picked.has(f))); setPicked(new Set()); }}>
            <Trash2 size={15} aria-hidden="true" />
            {locale === "ar" ? "حذف المحدد" : "Delete selected"} <span dir="ltr" className="tabular-nums">({picked.size})</span>
          </Button>
        ) : null}>
          {previews.length || videoTile ? (
            <ul ref={listRef} className="grid grid-cols-3 gap-sm tablet:grid-cols-5">
              {previews.map((p) => (
                <li
                  key={`${p.file.name}-${p.file.size}`}
                  data-flip={`${p.file.name}-${p.file.size}`}
                  draggable
                  onDragStart={(e) => { setDragFile(p.file); if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setDragImage(blankDragImage(), 0, 0); } e.dataTransfer?.setData("text/plain", p.file.name); }}
                  onDragOver={(e) => { if (dragFile) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; dropOn(p.file); } }}
                  onDrop={(e) => { e.preventDefault(); setDragFile(null); }}
                  onDragEnd={() => setDragFile(null)}
                  className={cn(css.tile, "flex cursor-grab flex-col overflow-hidden rounded-lg", picked.has(p.file) && css.tileOn, dragFile === p.file && css.tileDrag)}
                >
                  <div className={cn(css.tileThumb, "relative aspect-[3/4] w-full overflow-hidden")}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview, never uploaded yet */}
                    <img src={p.url} alt={p.file.name} className="h-full w-full object-cover" />
                    <input
                      type="checkbox"
                      checked={picked.has(p.file)}
                      onChange={() => setPicked((prev) => { const next = new Set(prev); if (next.has(p.file)) next.delete(p.file); else next.add(p.file); return next; })}
                      aria-label={locale === "ar" ? "تحديد الصورة" : "Select the image"}
                      className={cn(css.tick, "absolute start-2 top-2 h-5 w-5")}
                    />
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t("marketplaceSeller.image.removeQueued", { name: p.file.name })}
                      className={cn(css.tileDel, "absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-md disabled:opacity-50")}
                      onClick={() => onChange(files.filter((f) => f !== p.file))}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
              {videoTile}
            </ul>
          ) : null}
          {extra}
          {files.length + extraCount + videoCount === 0 ? <p className="text-label text-fg-muted">{t("marketplaceSeller.image.empty")}</p> : null}
        </MediaListBox> : null}
        <MediaDropzone
          kind="image"
          accept={[...ACCEPTED_IMAGE_TYPES, ...(onVideoFile ? videoAccept : [])].join(",")}
          multiple
          disabled={disabled}
          onFiles={add}
          onGallery={() => onGallery?.()}
          galleryDisabled={!onGallery || galleryDisabled}
        >
          <MediaChips kind="image" />
        </MediaDropzone>

      </div>
      {message ? (
        <p role="alert" className="text-label text-danger">
          {message}
        </p>
      ) : null}

    </div>
  );
}
