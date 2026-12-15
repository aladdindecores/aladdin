"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { Button, Select } from "@/components/ui/controls";
import { MediaChips, MediaDropzone, MediaListBox } from "./media-card";
import { UploadQueue, useUploadQueue } from "./upload-queue";
import { UploadFailure as VideoUploadFailure, uploadVideo } from "@/features/video/upload-engine";
import { cn } from "@/lib/ui/cn";
import { ArrowDown, ArrowUp, RefreshCw, Trash2 } from "lucide-react";
import css from "./product-media.module.css";
import { VideoTile } from "./video-tile";
import { useFlip, blankDragImage } from "./use-flip";
import { finishPendingImageRemovalsAction, removeImageAction, setProductVideoAction, setProductVideoPositionAction, updateImagesAction } from "@/server/actions/marketplace-seller";
import { errorKey } from "./errors";
import { UPLOAD_VIDEO_TYPES } from "@/lib/media/upload-limits";
import { ACCEPTED_IMAGE_TYPES, MARKETPLACE_VIDEO_UPLOADS_ENABLED, MAX_MEDIA_SLOTS, replaceProductImage, uploadMediaBatch } from "./image-upload";
import type { SellerProductImage } from "@/server/queries/marketplace-seller-catalog";

type Arranged = SellerProductImage;

/**
 * Product images through the trusted workflow:
 *   1. the server issues an org/product-scoped key and a pending row;
 *   2. the browser uploads the bytes to that key (the storage policy refuses any
 *      key the server did not issue);
 *   3. the server CONFIRMS by finding the object in storage — only then is the
 *      image shown as uploaded.
 * An uploaded image is never "approved": its content stays pending review until a
 * verification pipeline exists, and customers do not see it before that.
 */
export function ImagesPanel({
  productId,
  images,
  pendingRemovals = 0,
  variants,
  onGallery,
  galleryDisabled,
  organizationId,
  videoEnabled = false,
  video = null,
}: {
  productId: string;
  images: SellerProductImage[];
  /** Removals marked but not confirmed deleted yet — shown so a failed delete is retried, not forgotten. */
  pendingRemovals?: number;
  variants: { id: string; sku: string }[];
  /** Opens the media gallery; the card's "choose from the gallery" button. */
  onGallery?: () => void;
  galleryDisabled?: boolean;
  /** With `videoEnabled`, a video dropped here goes to the showroom gallery and is set as the product's video. */
  organizationId?: string;
  videoEnabled?: boolean;
  /** The product video: a tile of the same grid, placed (and dragged) among the images. */
  video?: { id: string; poster?: string | null; title?: string; position: number | null; onRemove: () => void } | null;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [items, setItems] = useState<Arranged[]>(images.filter((i) => i.uploadState === "confirmed"));
  const [dirty, setDirty] = useState(false);
  // Bumped by every edit, so a save that finishes after a newer edit does not clear it.
  const revision = useRef(0);
  const touch = () => { revision.current += 1; setDirty(true); };
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);
  const [pending, startTransition] = useTransition();
  const queue = useUploadQueue();

  // A server refresh (after an upload) brings new signed URLs: take them unless the seller is mid-arrangement.
  useEffect(() => {
    if (!dirty) setItems(images.filter((i) => i.uploadState === "confirmed"));
  }, [images, dirty]);

  const [videoPos, setVideoPos] = useState<number | null>(video?.position ?? null);
  useEffect(() => {
    if (!dirty) setVideoPos(video?.position ?? null);
  }, [video?.position, dirty]);
  // Images and the video in ONE order: the video sits at its saved place (after the last image when it has none).
  const entries: ({ key: string; img: Arranged } | { key: "video"; img?: undefined })[] = items.map((img) => ({ key: img.id, img }));
  if (video) entries.splice(Math.min(videoPos ?? items.length, items.length), 0, { key: "video" });
  const listRef = useRef<HTMLUListElement>(null);
  useFlip(listRef, entries.map((e) => e.key).join("|"));

  const full = items.length >= MAX_MEDIA_SLOTS;

  const upload = async (files: FileList | File[]) => {
    setMessage(null);
    const all = Array.from(files);
    const videoFiles = videoEnabled && organizationId ? all.filter((f) => f.type.startsWith("video/")) : [];
    const imageFiles = all.filter((f) => !videoFiles.includes(f));
    // Only the free slots are used: the rest of the batch is reported, never silently dropped.
    const room = Math.max(0, MAX_MEDIA_SLOTS - items.length);
    const sending = imageFiles.slice(0, room);
    const failures: { name: string; code: string }[] = [];
    for (const f of imageFiles.slice(room)) failures.push({ name: f.name, code: "too_many_images" });
    const entries = queue.add([...sending, ...videoFiles.slice(0, 1)]);
    for (const f of videoFiles.slice(1)) failures.push({ name: f.name, code: "too_many_images" });
    const byFile = new Map(entries.map((e) => [e.file, e.id]));
    const [video] = videoFiles;
    const videoJob = video && organizationId
      ? (async () => {
          const id = byFile.get(video)!;
          queue.patch(id, { status: "uploading", percent: 0 });
          try {
            const videoId = await uploadVideo({ file: video, title: video.name.slice(0, 120), scope: "marketplace", organizationId, onProgress: (f) => queue.patch(id, { percent: Math.round(f * 100) }), signal: new AbortController().signal });
            const set = await setProductVideoAction(productId, videoId);
            if (!set.ok) throw new Error(set.code);
            queue.patch(id, { status: "done", percent: 100 });
          } catch (error) {
            failures.push({ name: video.name, code: error instanceof VideoUploadFailure && error.code === "size" ? "video_too_large" : "video_upload_failed" });
            queue.patch(id, { status: "failed", error: t(errorKey("video_upload_failed")) });
          }
        })()
      : Promise.resolve();
    const imageFailures = sending.length
      ? await uploadMediaBatch(productId, sending, setBusy, undefined, (file, percent) => {
          const id = byFile.get(file);
          if (id !== undefined) queue.patch(id, { status: "uploading", percent });
        })
      : [];
    await videoJob;
    for (const f of sending) {
      const id = byFile.get(f)!;
      const failure = imageFailures.find((x) => x.name === f.name);
      if (failure) queue.patch(id, { status: "failed", error: t(errorKey(failure.code)) });
      else queue.patch(id, { status: "done", percent: 100 });
    }
    failures.push(...imageFailures);
    // Every refused file is listed: one oversize file never hides the others, and never stops them.
    if (failures.length > 0) setMessage({ tone: "error", text: failures.map((f) => `${f.name}: ${t(errorKey(f.code))}`).join(" · ") });
    setDirty(false);
    router.refresh();
  };

  const replace = async (file: File) => {
    const id = replaceTarget.current;
    replaceTarget.current = null;
    if (!id) return;
    setMessage(null);
    setBusy(file.name);
    const code = await replaceProductImage(id, file);
    setBusy(null);
    setMessage(code ? { tone: "error", text: t(errorKey(code)) } : { tone: "ok", text: t("marketplaceSeller.image.replaceSent") });
    setDirty(false);
    router.refresh();
  };

  const move = (index: number, by: -1 | 1) => {
    const next = [...items];
    const target = index + by;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setItems(next);
    touch();
  };

  const [dragId, setDragId] = useState<string | null>(null);
  const lastMove = useRef(0);
  const dropOn = (targetKey: string) => {
    if (!dragId || dragId === targetKey) return;
    // A tile that is still sliding would sit under the cursor and be swapped straight back: wait for the slide to end.
    const now = Date.now();
    if (now - lastMove.current < 300) return;
    lastMove.current = now;
    const keys = entries.map((e) => e.key);
    const from = keys.indexOf(dragId);
    const to = keys.indexOf(targetKey);
    if (from < 0 || to < 0) return;
    keys.splice(to, 0, keys.splice(from, 1)[0]!);
    const byId = new Map(items.map((i) => [i.id, i]));
    setItems(keys.filter((k) => k !== "video").map((k) => byId.get(k)!));
    if (video) setVideoPos(keys.indexOf("video"));
    touch();
  };

  const setVariant = (id: string, variantId: string) => {
    setItems((prev) =>
      prev.map((i) => (i.id === id ? { ...i, variantId: variantId || null, isPrimary: variantId ? false : i.isPrimary } : i)),
    );
    touch();
  };

  const saveArrangement = () => {
    setMessage(null);
    // The order is the priority: the first image of the product itself is its main image.
    const firstMain = items.find((i) => !i.variantId)?.id;
    const savedRevision = revision.current;
    startTransition(async () => {
      const r = await updateImagesAction(
        productId,
        items.map((i, index) => ({ id: i.id, sort_order: index, is_primary: i.id === firstMain, variant_id: i.variantId })),
      );
      if (!r.ok) return setMessage({ tone: "error", text: t(errorKey(r.code)) });
      if (video) {
        const p = await setProductVideoPositionAction(productId, Math.min(videoPos ?? items.length, items.length));
        if (!p.ok) return setMessage({ tone: "error", text: t(errorKey(p.code)) });
      }
      if (revision.current === savedRevision) setDirty(false);
      router.refresh();
    });
  };

  // A move, a new main image or a variant choice is saved by itself a moment later: no separate button.
  const autosave = useRef(saveArrangement);
  useEffect(() => { autosave.current = saveArrangement; });
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => autosave.current(), 700);
    return () => clearTimeout(timer);
  }, [dirty, items, videoPos]);

  const finishRemovals = () => {
    setMessage(null);
    startTransition(async () => {
      const r = await finishPendingImageRemovalsAction(productId);
      if (!r.ok) return setMessage({ tone: "error", text: t(errorKey(r.code)) });
      setMessage({ tone: "ok", text: t("marketplaceSeller.image.removalDone") });
      router.refresh();
    });
  };

  const remove = (id: string) => {
    setMessage(null);
    startTransition(async () => {
      const r = await removeImageAction(id);
      if (!r.ok) return setMessage({ tone: "error", text: t(errorKey(r.code)) });
      setItems((prev) => prev.filter((i) => i.id !== id));
      router.refresh();
    });
  };

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSelected = (id: string) => setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const removeSelected = () => {
    const ids = [...selected];
    setMessage(null);
    startTransition(async () => {
      const gone: string[] = [];
      for (const id of ids) {
        const r = await removeImageAction(id);
        if (!r.ok) { setMessage({ tone: "error", text: t(errorKey(r.code)) }); break; }
        gone.push(id);
      }
      setItems((prev) => prev.filter((i) => !gone.includes(i.id)));
      setSelected((prev) => new Set([...prev].filter((id) => !gone.includes(id))));
      router.refresh();
    });
  };
  const only = selected.size === 1 ? items.findIndex((i) => selected.has(i.id)) : -1;
  const onlyImg = only >= 0 ? items[only]! : null;

  const hasList = items.length > 0 || Boolean(video) || queue.items.length > 0 || pendingRemovals > 0;

  return (
    <div className="flex flex-col gap-md">
      <input
        ref={replaceRef}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES.join(",")}
        className="sr-only"
        aria-label={t("marketplaceSeller.image.replace")}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void replace(file);
          e.target.value = "";
        }}
      />

      <div className={cn("grid items-stretch gap-md", hasList && "desktop:grid-cols-2")}>
        {hasList ? <MediaListBox title={t("marketplaceSeller.image.added")} count={items.length + (video ? 1 : 0)} action={selected.size > 0 ? (
          <Button size="sm" variant="danger" disabled={pending} onClick={removeSelected}>
            <Trash2 size={15} aria-hidden="true" />
            {locale === "ar" ? "حذف المحدد" : "Delete selected"} <span dir="ltr" className="tabular-nums">({selected.size})</span>
          </Button>
        ) : null}>
          <UploadQueue items={queue.items} onDismiss={queue.dismiss} hideDone />
          {pendingRemovals > 0 ? (
            <div role="alert" className="flex flex-wrap items-center gap-sm rounded-md border border-warning/40 bg-warning/10 px-md py-sm">
              <p className="text-label text-fg-secondary">{t("marketplaceSeller.image.pendingRemoval", { count: pendingRemovals })}</p>
              <Button size="sm" variant="outline" onClick={finishRemovals} disabled={pending}>
                {t("marketplaceSeller.image.retryRemoval")}
              </Button>
            </div>
          ) : null}

          {items.length === 0 && !video ? (
            <p className="text-label text-fg-muted">{t("marketplaceSeller.image.empty")}</p>
          ) : (
            <>
              {onlyImg ? (
                <div className={cn(css.toolbar, "flex flex-wrap items-center gap-2 rounded-lg p-2")} role="toolbar" aria-label={t("marketplaceSeller.image.title")}>
                  <div className="min-w-40 flex-1">
                    <Select aria-label={t("marketplaceSeller.image.forVariant")} value={onlyImg.variantId ?? ""} onChange={(e) => setVariant(onlyImg.id, e.target.value)} size="compact">
                      <option value="">{t("marketplaceSeller.image.forProduct")}</option>
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>{v.sku}</option>
                      ))}
                    </Select>
                  </div>
                  <button type="button" className={cn(css.tileBtn, "grid h-8 w-8 place-items-center rounded-md disabled:opacity-40")} onClick={() => move(only, -1)} disabled={only === 0} aria-label={t("marketplaceSeller.image.moveEarlier")} title={t("marketplaceSeller.image.moveEarlier")}>
                    <ArrowUp size={15} aria-hidden="true" />
                  </button>
                  <button type="button" className={cn(css.tileBtn, "grid h-8 w-8 place-items-center rounded-md disabled:opacity-40")} onClick={() => move(only, 1)} disabled={only === items.length - 1} aria-label={t("marketplaceSeller.image.moveLater")} title={t("marketplaceSeller.image.moveLater")}>
                    <ArrowDown size={15} aria-hidden="true" />
                  </button>
                  {onlyImg.status === "verified" ? (
                    <button
                      type="button"
                      className={cn(css.tileBtn, "grid h-8 w-8 place-items-center rounded-md disabled:opacity-40")}
                      disabled={pending || Boolean(busy)}
                      aria-label={t("marketplaceSeller.image.replace")}
                      title={t("marketplaceSeller.image.replace")}
                      onClick={() => {
                        replaceTarget.current = onlyImg.id;
                        replaceRef.current?.click();
                      }}
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
              <ul ref={listRef} onDragOver={(e) => { if (dragId) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; } }} className="grid grid-cols-3 gap-sm tablet:grid-cols-5">
                {entries.map((entry) => entry.key === "video" ? (
                  <VideoTile
                    key="video"
                    id={video!.id}
                    poster={video!.poster}
                    title={video!.title}
                    disabled={pending}
                    onRemove={video!.onRemove}
                    dragging={dragId === "video"}
                    liProps={{
                      draggable: true,
                      onDragStart: (e) => { setDragId("video"); if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setDragImage(blankDragImage(), 0, 0); } e.dataTransfer?.setData("text/plain", "video"); },
                      onDragOver: (e) => { if (dragId) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; dropOn("video"); } },
                      onDrop: (e) => { e.preventDefault(); setDragId(null); },
                      onDragEnd: () => setDragId(null),
                      ...{ "data-flip": "video" },
                    }}
                  />
                ) : ((img) => (
                  <li
                    key={img.id}
                    data-flip={img.id}
                    draggable
                    onDragStart={(e) => { setDragId(img.id); if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setDragImage(blankDragImage(), 0, 0); } e.dataTransfer?.setData("text/plain", img.id); }}
                    onDragOver={(e) => { if (dragId) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "move"; dropOn(img.id); } }}
                    onDrop={(e) => { e.preventDefault(); setDragId(null); }}
                    onDragEnd={() => setDragId(null)}
                    className={cn(css.tile, "flex cursor-grab flex-col overflow-hidden rounded-lg", selected.has(img.id) && css.tileOn, dragId === img.id && css.tileDrag)}
                  >
                    <div className={cn(css.tileThumb, "relative aspect-[3/4] w-full overflow-hidden")}>
                      {img.url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL of a private object
                        <img src={img.url} alt="" className="h-full w-full object-cover" />
                      ) : null}
                      <input
                        type="checkbox"
                        checked={selected.has(img.id)}
                        onChange={() => toggleSelected(img.id)}
                        aria-label={locale === "ar" ? "تحديد الصورة" : "Select the image"}
                        className={cn(css.tick, "absolute start-2 top-2 h-5 w-5")}
                      />
                      <button type="button" onClick={() => remove(img.id)} disabled={pending} aria-label={t("marketplaceSeller.image.remove")} title={t("marketplaceSeller.image.remove")} className={cn(css.tileDel, "absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50")}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))(entry.img!))}
              </ul>
            </>
          )}

        </MediaListBox> : null}
        <MediaDropzone
          kind="image"
          accept={(MARKETPLACE_VIDEO_UPLOADS_ENABLED || videoEnabled ? [...ACCEPTED_IMAGE_TYPES, ...UPLOAD_VIDEO_TYPES] : ACCEPTED_IMAGE_TYPES).join(",")}
          multiple
          onFiles={(files) => void upload(files)}
          onGallery={() => onGallery?.()}
          galleryDisabled={!onGallery || galleryDisabled}
        >
          <MediaChips kind="image" />
        {full ? (
          <p className="text-label text-danger" data-testid="image-slots">{t("marketplaceSeller.image.limitReached")}</p>
        ) : null}
      </MediaDropzone>

      </div>

      {message ? (
        <p role={message.tone === "error" ? "alert" : "status"} className={cn("text-label", message.tone === "error" ? "text-danger" : "text-success")}>
          {message.text}
        </p>
      ) : null}
    </div>
  );
}
