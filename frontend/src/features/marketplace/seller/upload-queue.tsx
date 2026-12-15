"use client";

import { PdfIcon } from "./pdf-icon";
import { useCallback, useRef, useState } from "react";
import { CheckCircle2, Image as ImageGlyph, Play, Trash2, UploadCloud } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import css from "./upload-queue.module.css";

export type QueuedUpload = {
  id: number;
  file: File;
  percent: number;
  status: "waiting" | "uploading" | "done" | "failed";
  error?: string;
  /** What the file became in the gallery once it was stored, so a finished card can take it back. */
  remote?: { kind: "file" | "video"; id: string };
};

/** The files being sent, each with its own progress; shared by the gallery dialog and the product form cards. */
export function useUploadQueue() {
  const [items, setItems] = useState<QueuedUpload[]>([]);
  const nextId = useRef(0);
  const add = useCallback((files: File[]): QueuedUpload[] => {
    const batch = files.map((file): QueuedUpload => ({ id: ++nextId.current, file, percent: 0, status: "waiting" }));
    setItems((prev) => [...prev, ...batch]);
    return batch;
  }, []);
  const patch = useCallback((id: number, change: Partial<QueuedUpload>) => setItems((prev) => prev.map((u) => (u.id === id ? { ...u, ...change } : u))), []);
  const patchFile = useCallback((file: File, change: Partial<QueuedUpload>) => setItems((prev) => prev.map((u) => (u.file === file ? { ...u, ...change } : u))), []);
  const dismiss = useCallback((id: number) => setItems((prev) => prev.filter((u) => u.id !== id)), []);
  const busy = items.some((u) => u.status === "waiting" || u.status === "uploading");
  return { items, add, patch, patchFile, dismiss, busy };
}

const sizeLabel = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

function kindOf(file: File): "video" | "pdf" | "image" {
  if (file.type.startsWith("video/")) return "video";
  if (file.type === "application/pdf") return "pdf";
  return "image";
}

/**
 * "Uploading (n)": one card per file with its name, size, a progress bar and its percent. A finished file says so,
 * a refused one shows why. Takes its colours from the surface around it, so it sits on the light card and the dark dialog.
 */
export function UploadQueue({ items: all, onDismiss, className, doneRemoveLabel, hideDone = false }: { /** Hide finished files (the list beside it shows them already). */ hideDone?: boolean; items: QueuedUpload[]; onDismiss: (id: number) => void; className?: string; /** Label of the trash button on a finished card, when it deletes the stored file. */ doneRemoveLabel?: string }) {
  const { locale } = useI18n();
  const tx = (a: string, e: string) => (locale === "ar" ? a : e);
  const items = hideDone ? all.filter((u) => u.status !== "done") : all;
  if (items.length === 0) return null;
  const active = items.filter((u) => u.status === "waiting" || u.status === "uploading").length;
  return (
    <section className={cn(css.panel, "flex min-w-0 flex-col gap-3 rounded-hero p-md", className)} aria-label={tx("جاري الرفع", "Uploading")} data-testid="upload-queue">
      <h3 className="flex items-center justify-between gap-2 text-body font-semibold">
        <span>{active > 0 ? tx("جاري الرفع", "Uploading") : tx("تم الرفع", "Uploaded")} <span dir="ltr" className="tabular-nums">({items.length})</span></span>
        <UploadCloud size={20} aria-hidden="true" className={css.accent} />
      </h3>
      <ul className="flex max-h-72 flex-col gap-2 overflow-y-auto">
        {items.map((u) => {
          const kind = kindOf(u.file);
          const Glyph = kind === "video" ? Play : ImageGlyph;
          return (
            <li key={u.id} className={cn(css.row, "flex items-center gap-3 rounded-lg p-2.5", u.status === "failed" && css.failed)}>
              {kind === "pdf" ? <PdfIcon className="h-10 w-9 shrink-0" /> : <span aria-hidden="true" className={cn(css.glyph, "grid h-10 w-10 shrink-0 place-items-center rounded-md")}><Glyph size={20} /></span>}
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 text-label">
                  <span className="min-w-0 flex-1 truncate" dir="auto" title={u.file.name}>{u.file.name}</span>
                  <span className="shrink-0 tabular-nums opacity-70" dir="ltr">{sizeLabel(u.file.size)}</span>
                </div>
                {u.status === "done" ? (
                  <p className={cn(css.ok, "flex items-center gap-1.5 text-label font-medium")}><CheckCircle2 size={14} aria-hidden="true" />{tx("تم الرفع بنجاح", "Uploaded")}</p>
                ) : u.status === "failed" ? (
                  <p role="alert" className={cn(css.err, "text-label")}>{u.error}</p>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="w-10 shrink-0 text-label font-semibold tabular-nums" dir="ltr">{u.percent}%</span>
                      <div role="progressbar" aria-label={u.file.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={u.percent} className={cn(css.track, "h-1.5 flex-1 overflow-hidden rounded-pill")}>
                        <div className={cn(css.fill, "h-full rounded-pill transition-[width]")} style={{ width: `${u.percent}%` }} />
                      </div>
                    </div>
                    {u.status === "uploading" && u.percent >= 100 ? <p className="text-label opacity-70">{tx("جارٍ الفحص…", "Checking…")}</p> : null}
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(u.id)}
                disabled={u.status === "uploading"}
                aria-label={u.status === "done" && doneRemoveLabel ? doneRemoveLabel : tx("إزالة", "Remove")}
                title={u.status === "done" && doneRemoveLabel ? doneRemoveLabel : undefined}
                className={cn(css.dismiss, "grid h-9 w-9 shrink-0 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-30")}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
