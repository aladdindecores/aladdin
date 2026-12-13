"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CloudUpload, FileText, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";

/** Sends one file, reporting the percent of bytes sent. Resolves to the message to show when it failed, or null. */
export type FileSender = (file: File, onPercent: (percent: number) => void) => Promise<string | null>;

type Item = { id: number; file: File; percent: number; status: "waiting" | "uploading" | "done" | "failed"; error?: string };

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** A small preview for pictures, a file icon for everything else. */
function Thumb({ file }: { file: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file.type.startsWith("image/") || !URL.createObjectURL) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-sm border bg-surface-2 text-fg-secondary" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local blob URL, nothing for the image optimizer */}
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : (
        <span className="flex flex-col items-center gap-0.5">
          <FileText size={20} />
          <span className="rounded-sm bg-danger px-1 text-label font-bold leading-4 text-surface" dir="ltr">{file.name.split(".").pop()?.slice(0, 4).toUpperCase()}</span>
        </span>
      )}
    </span>
  );
}

/**
 * A button that opens the upload window: a drop zone and one progress card per file, sent one after another. The window
 * only hides when closed, so uploads carry on and their cards are still there when it is opened again.
 */
export function FileUpload({ trigger, title, subtitle, label, hint, accept, multiple = false, disabled = false, send, onDone, inputId, testId, zoneTestId, children }: {
  /** Text of the button that opens the window. */
  trigger: string;
  title: string;
  subtitle?: string;
  /** Heading of the drop zone and accessible name of the file input. */
  label: string;
  /** Allowed types and size, shown in the drop zone. */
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
  /** Fields shown above the drop zone. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const nextId = useRef(0);
  const removed = useRef(new Set<number>());
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const locked = disabled || busy;

  // jsdom and very old browsers have no showModal; the attribute still shows the window there.
  const open = () => (dialog.current?.showModal ? dialog.current.showModal() : dialog.current?.setAttribute("open", ""));
  const close = () => (dialog.current?.close ? dialog.current.close() : dialog.current?.removeAttribute("open"));

  const patch = (id: number, change: Partial<Item>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...change } : i)));
  const remove = (id: number) => {
    removed.current.add(id);
    setItems((list) => list.filter((i) => i.id !== id));
  };

  const run = async (batch: Item[]) => {
    setBusy(true);
    for (const item of batch) {
      if (removed.current.has(item.id)) continue;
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
    <>
      <Button type="button" variant="outline" onClick={open} disabled={disabled}>
        <CloudUpload size={16} aria-hidden="true" />
        {trigger}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-lg border bg-surface p-0 text-start text-fg shadow-lg backdrop:bg-brand-basalt/60"
        onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      >
        <div className="flex flex-col gap-md p-lg">
          <div className="flex items-start justify-between gap-md">
            <div>
              <h2 id={titleId} className="text-title text-fg">{title}</h2>
              {subtitle ? <p className="text-label text-fg-muted">{subtitle}</p> : null}
            </div>
            <button type="button" onClick={close} aria-label={t("fileUpload.close")} className="rounded-sm p-1 text-fg-muted hover:bg-surface-hover hover:text-fg">
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          {children}

          <label
            data-testid={zoneTestId}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed border-strong px-4 py-6 text-center transition-colors hover:bg-surface-hover focus-within:ring-2",
              over && "bg-surface-hover",
              locked && "pointer-events-none opacity-60",
            )}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}
          >
            <span className="text-fg-secondary" aria-hidden="true"><CloudUpload size={24} strokeWidth={1.5} /></span>
            <span className="text-body font-semibold text-fg">{label}</span>
            <span className="text-label text-fg-muted underline underline-offset-2">{t("fileUpload.browse")}</span>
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
                <li key={item.id} className={cn("flex items-center gap-3 rounded-md border p-2", item.status === "failed" && "border-danger")}>
                  <Thumb file={item.file} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-2">
                      <p className="min-w-0 truncate text-label font-medium text-fg"><bdi>{item.file.name}</bdi></p>
                      <span className="shrink-0 text-label text-fg-muted" dir="ltr">{size(item.file.size)}</span>
                      <button
                        type="button"
                        className="ms-auto shrink-0 rounded-sm p-1 text-fg-muted hover:bg-surface-hover hover:text-danger disabled:opacity-40"
                        // A file already on the wire cannot be stopped; it can be removed once it has settled.
                        disabled={item.status === "uploading"}
                        aria-label={t("fileUpload.remove", { name: item.file.name })}
                        onClick={() => remove(item.id)}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                    {item.status === "failed" ? (
                      <p className="text-label text-danger" role="alert">
                        <span>{item.error}</span>{" "}
                        <button type="button" disabled={locked} onClick={() => void run([item])} className="font-semibold underline underline-offset-2 disabled:opacity-60">
                          {t("fileUpload.retry")}
                        </button>
                      </p>
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <div role="progressbar" aria-label={item.file.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.percent} className="h-1.5 flex-1 overflow-hidden rounded-pill bg-surface-2">
                            <div className="h-full rounded-pill bg-accent transition-[width]" style={{ width: `${item.percent}%` }} />
                          </div>
                          <span className="w-10 shrink-0 text-end text-label text-fg-secondary" dir="ltr">{item.percent}%</span>
                        </div>
                        <p className="sr-only" role="status">{t(`fileUpload.${item.status === "uploading" && item.percent >= 100 ? "checking" : item.status}`)}</p>
                        {item.status === "uploading" && item.percent >= 100 ? <p className="text-label text-fg-muted" aria-hidden="true">{t("fileUpload.checking")}</p> : null}
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex justify-end border-t pt-md">
            <Button type="button" variant="accent" onClick={close}>{t("fileUpload.finish")}</Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
