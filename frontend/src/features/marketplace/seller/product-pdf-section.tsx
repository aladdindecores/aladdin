"use client";

import { useNavBase } from "@/components/layout/workspace-nav";
import { PdfIcon } from "./pdf-icon";
import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { CheckIcon, TrashIcon } from "@/components/ui/icons";
import { cn } from "@/lib/ui/cn";
import { MARKETPLACE_PDF_TYPE } from "@/lib/storage/marketplace-images";
import {
  clearProductPdfAction,
  getProductPdfAction,
  setProductPdfAction,
  type GalleryItem,
  type ProductPdf,
} from "@/server/actions/marketplace-seller";
import { GalleryPicker } from "./gallery-picker";
import { uploadGalleryPdf } from "./image-upload";
import { errorKey } from "./errors";
import { MediaChips, MediaDropzone, MediaListBox } from "./media-card";
import { UploadQueue, useUploadQueue } from "./upload-queue";
import css from "./product-media.module.css";

/**
 * The product's optional PDF, apart from the images. A saved product stores the choice at once; a new product keeps
 * it (`value`/`onChange`) and the form attaches it after the first save. The file always lives in the gallery.
 */
export function ProductPdfSection({
  organizationId,
  productId,
  value,
  onChange,
  disabled,
}: {
  organizationId: string;
  productId?: string;
  /** New product only: the file chosen so far. */
  value: ProductPdf | null;
  onChange: (pdf: ProductPdf | null) => void;
  disabled?: boolean;
}) {
  const { t, locale } = useI18n();
  const base = useNavBase();
  const [saved, setSaved] = useState<ProductPdf | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const queue = useUploadQueue();
  // The size is not stored with the file; it is known only for a file uploaded in this visit.
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!productId) return;
    let live = true;
    void getProductPdfAction(productId).then((r) => {
      if (live && r.ok) setSaved(r.pdf);
    });
    return () => {
      live = false;
    };
  }, [productId]);

  const current = productId ? saved : value;

  const choose = async (pdf: ProductPdf) => {
    setError(null);
    if (!productId) return onChange(pdf);
    const r = await setProductPdfAction(productId, pdf.fileId);
    if (!r.ok) return setError(t(errorKey(r.code)));
    setSaved(pdf);
  };

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    const [entry] = queue.add([file]);
    const id = entry!.id;
    queue.patch(id, { status: "uploading", percent: 0 });
    const r = await uploadGalleryPdf(organizationId, file, (percent) => queue.patch(id, { percent }));
    if ("code" in r) {
      queue.patch(id, { status: "failed", error: t(errorKey(r.code)) });
      setError(t(errorKey(r.code)));
    } else {
      queue.patch(id, { status: "done", percent: 100 });
      setSizes((prev) => ({ ...prev, [r.fileId]: file.size }));
      await choose({ fileId: r.fileId, name: file.name });
    }
    setBusy(false);
  };

  const remove = async () => {
    setError(null);
    if (!productId) return onChange(null);
    const r = await clearProductPdfAction(productId);
    if (!r.ok) return setError(t(errorKey(r.code)));
    setSaved(null);
  };

  const pick = async (items: GalleryItem[]) => {
    const item = items[0];
    if (item) await choose({ fileId: item.id, name: item.name ?? "" });
  };

  const hasList = current !== null && current !== undefined || queue.items.length > 0;

  return (
    <div className="flex flex-col gap-md">
      <div className={cn("grid items-start gap-md", hasList && "desktop:grid-cols-2")}>
        {hasList ? <MediaListBox title={locale === "ar" ? "الملف المرفق" : "Attached file"} count={current ? 1 : 0}>
          <UploadQueue items={queue.items} onDismiss={queue.dismiss} hideDone />
          {current ? (
            <div className={cn(css.row, "flex flex-wrap items-center gap-3 rounded-lg p-3")}>
              <PdfIcon className="h-12 w-11" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-body font-semibold" dir="auto" title={current.name ?? ""}>
                  {current.name || t("marketplaceSeller.pdf.title")}
                </span>
                <span className={cn(css.muted, "text-label tabular-nums")} dir="ltr">
                  PDF{sizes[current.fileId] ? ` · ${sizes[current.fileId]! >= 1048576 ? `${(sizes[current.fileId]! / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(sizes[current.fileId]! / 1024))} KB`}` : ""}
                </span>
              </span>
              <span className={cn(css.ok, "inline-flex items-center gap-1 rounded-pill px-3 py-1 text-label font-medium")}>
                <CheckIcon size={13} />
                {locale === "ar" ? "تم الرفع بنجاح" : "Uploaded"}
              </span>
              {productId ? (
                <a href={`${base}/marketplace/pdf/${current.fileId}`} target="_blank" rel="noopener noreferrer" className="text-label text-accent underline">
                  {t("marketplaceSeller.pdf.open")}
                </a>
              ) : null}
              <button
                type="button"
                disabled={disabled || busy}
                aria-label={t("marketplaceSeller.pdf.remove")}
                title={t("marketplaceSeller.pdf.remove")}
                onClick={() => void remove()}
                className={cn(css.danger, "grid h-10 w-10 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50")}
              >
                <TrashIcon size={18} />
              </button>
            </div>
          ) : (
            <p className="text-body text-fg-muted">{t("marketplaceSeller.pdf.none")}</p>
          )}
        </MediaListBox> : null}
        <MediaDropzone
          kind="pdf"
          accept={MARKETPLACE_PDF_TYPE}
          disabled={disabled || busy}
          onFiles={(files) => { const file = files[0]; if (file) void upload(file); }}
          onGallery={() => setPicking(true)}
        >
          <MediaChips kind="pdf" />
        </MediaDropzone>
      </div>
      {!productId && value ? <p className="text-label text-fg-muted">{t("marketplaceSeller.pdf.queued")}</p> : null}
      {picking ? (
        <GalleryPicker organizationId={organizationId} max={1} kind="pdf" onPick={pick} onClose={() => setPicking(false)} />
      ) : null}
      {error ? (
        <p role="alert" className="text-label text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
