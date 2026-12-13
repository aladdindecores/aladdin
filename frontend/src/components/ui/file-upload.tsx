"use client";

import { useRef, useState } from "react";
import { FileTextIcon, TrashIcon, UploadIcon } from "@/components/ui/icons";
import { Button } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";

/** Sends one file, reporting the percent of bytes sent. Resolves to the message to show when it failed, or null. */
export type FileSender = (file: File, onPercent: (percent: number) => void) => Promise<string | null>;

type Item = { id: number; file: File; percent: number; status: "waiting" | "uploading" | "done" | "failed"; error?: string };

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** A drop zone with one progress card per file; files are sent one after another. A card keeps its error until removed. */
export function FileUpload({ label, hint, accept, multiple = false, disabled = false, send, onDone, inputId, testId, zoneTestId }: {
  /** Accessible name of the file input. */
  label: string;
  /** Allowed types and size, shown under the drop zone. */
  hint: string;
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  send: FileSender;
  /** Called once after a batch, whatever its outcome. */
  onDone?: () => void;
  inputId?: string;
  testId?: string;
  zoneTestId?: string;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const nextId = useRef(0);
  const locked = disabled || busy;

  const patch = (id: number, change: Partial<Item>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));

  const run = async (batch: Item[]) => {
    setBusy(true);
    for (const item of batch) {
      patch(item.id, { status: "uploading", percent: 0, error: undefined });
      let error: string | null;
      try {
        error = await send(item.file, (percent) => patch(item.id, { percent }));
      } catch {
        error = t("fileUpload.failed");
      }
      patch(item.id, error ? { status: "failed", error } : { status: "done", percent: 100 });
    }
    setBusy(false);
    onDone?.();
  };

  const pick = (list: FileList | null) => {
    const files = list ? [...list].slice(0, multiple ? undefined : 1) : [];
    if (files.length === 0 || locked) return;
    const batch: Item[] = files.map((file) => ({ id: ++nextId.current, file, percent: 0, status: "waiting" }));
    setItems((current) => [...current.filter((i) => i.status !== "done"), ...batch]);
    void run(batch);
  };

  return (
    <div className="flex w-full flex-col gap-sm">
      <label
        data-testid={zoneTestId}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed border-strong bg-surface px-4 py-6 text-center transition-colors hover:bg-surface-hover focus-within:ring-2",
          over && "bg-surface-hover",
          locked && "pointer-events-none opacity-60",
        )}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
      >
        <span className="rounded-md border p-2 text-fg-secondary" aria-hidden="true"><UploadIcon size={20} /></span>
        <span className="text-body text-fg"><span className="font-semibold text-accent">{t("fileUpload.browse")}</span> {t("fileUpload.drop")}</span>
        <span className="text-label text-fg-muted">{hint}</span>
        <input
          id={inputId}
          data-testid={testId}
          type="file"
          className="sr-only"
          accept={accept}
          multiple={multiple}
          disabled={locked}
          aria-label={label}
          onChange={(e) => { pick(e.target.files); e.target.value = ""; }}
        />
      </label>

      {items.length > 0 ? (
        <ul className="flex flex-col gap-sm">
          {items.map((item) => (
            <li key={item.id} className={cn("flex gap-3 rounded-md border bg-surface p-3", item.status === "failed" && "border-danger")}>
              <FileTextIcon size={28} />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-label font-medium text-fg"><bdi>{item.file.name}</bdi></p>
                    <p className={cn("text-label", item.status === "failed" ? "text-danger" : "text-fg-muted")} role={item.status === "failed" ? "alert" : "status"}>
                      <span dir="ltr">{size(item.file.size)}</span>
                      {" · "}
                      <span>{item.status === "failed" ? item.error : t(`fileUpload.${item.status === "uploading" && item.percent >= 100 ? "checking" : item.status}`)}</span>
                    </p>
                  </div>
                  {item.status === "done" || item.status === "failed" ? (
                    <Button variant="ghost" size="sm" aria-label={t("fileUpload.remove", { name: item.file.name })} onClick={() => setItems((list) => list.filter((i) => i.id !== item.id))}>
                      <TrashIcon size={15} />
                    </Button>
                  ) : null}
                </div>
                {item.status === "failed" ? (
                  <button type="button" disabled={locked} onClick={() => void run([item])} className="self-start text-label font-semibold text-accent hover:underline disabled:opacity-60">
                    {t("fileUpload.retry")}
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <div role="progressbar" aria-label={item.file.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percent} className="h-2 flex-1 overflow-hidden rounded-pill bg-surface-2">
                      <div className="h-full rounded-pill bg-accent transition-[width]" style={{ width: `${item.percent}%` }} />
                    </div>
                    <span className="w-10 text-end text-label text-fg-secondary" dir="ltr">{item.percent}%</span>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
