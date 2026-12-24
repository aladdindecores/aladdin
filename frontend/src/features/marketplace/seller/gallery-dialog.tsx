"use client";

import { useNavBase } from "@/components/layout/workspace-nav";
import { VideoPlayer } from "@/features/video/video-player";
import { PdfIcon } from "./pdf-icon";
import { recalledVideoFrame } from "@/features/video/video-frame";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, CloudUpload, ExternalLink, Image as ImageGlyph, ChevronLeft, ChevronRight, FileCheck, LayoutGrid, Pencil, Play, Search, Check, Trash2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n/context";
import { Select } from "@/components/ui/controls";
import { cn } from "@/lib/ui/cn";
import { deleteGalleryFilesAction, listGalleryAction, listGalleryVideosAction, setGalleryFileNameAction, type GalleryItem } from "@/server/actions/marketplace-seller";
import type { ManagedVideo } from "@/server/queries/videos";
import { UploadFailure, uploadVideo } from "@/features/video/upload-engine";
import { UPLOAD_VIDEO_TYPES } from "@/lib/media/upload-limits";
import { MARKETPLACE_PDF_TYPE } from "@/lib/storage/marketplace-images";
import { ACCEPTED_IMAGE_TYPES, uploadGalleryImages, uploadGalleryPdf } from "./image-upload";
import { errorKey } from "./errors";
import { UploadQueue, useUploadQueue } from "./upload-queue";
import { MediaChips } from "./media-card";
import css from "./gallery-dialog.module.css";

/** One page of the gallery: small, so the thumbnails (each a signed URL) are fetched as the seller scrolls, not all at once. */
const PAGE = 12;
type Filter = "all" | "images" | "videos";
type Sort = "newest" | "oldest";

const minutes = (seconds: number | null) => (seconds == null ? null : `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`);

/**
 * "Choose from the gallery": the showroom's files in one dialog, for images (with the showroom's videos beside them,
 * when the product is saved) and for PDFs. The dialog has a fixed height: the header and the footer stay, the middle
 * scrolls, and the next page of files loads when its end comes into view.
 */
export function GalleryDialog({
  organizationId,
  max,
  kind = "pdf",
  onPick,
  onClose,
  withVideos = false,
  onPickVideo,
}: {
  organizationId: string;
  max: number;
  kind?: "pdf" | "image";
  onPick: (items: GalleryItem[]) => void | Promise<void>;
  onClose: () => void;
  /** Images only, a saved product: offer the showroom's videos too. */
  withVideos?: boolean;
  onPickVideo?: (videoId: string) => void | Promise<void>;
}) {
  const { t, locale } = useI18n();
  const base = useNavBase();
  const ar = locale === "ar";
  const tx = (a: string, e: string) => (ar ? a : e);
  const videosOn = kind === "image" && withVideos && onPickVideo !== undefined;

  const [query, setQuery] = useState("");
  const [items, setItems] = useState<GalleryItem[]>([]);
  const [total, setTotal] = useState(0);
  const [videos, setVideos] = useState<ManagedVideo[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [chosen, setChosen] = useState<Map<string, GalleryItem>>(new Map());
  const [chosenVideo, setChosenVideo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState<Sort>("newest");
  const [editing, setEditing] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [editingVideo, setEditingVideo] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ kind: "file"; item: GalleryItem } | { kind: "video"; video: ManagedVideo } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const queue = useUploadQueue();
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const request = useRef(0);

  const load = useCallback(
    async (q: string, offset: number) => {
      const mine = ++request.current;
      setLoading(true);
      const r = await listGalleryAction(organizationId, q, offset, kind, PAGE);
      if (mine !== request.current) return; // a newer search replaced this one
      setLoading(false);
      if (!r.ok) return setError(t(errorKey(r.code)));
      setError(null);
      setLoadedQuery(q);
      setTotal(r.total);
      setItems((prev) => (offset === 0 ? r.items : [...prev, ...r.items.filter((i) => !prev.some((p) => p.id === i.id))]));
    },
    [organizationId, t, kind],
  );

  const loadVideos = useCallback(async () => {
    if (!videosOn) return;
    const r = await listGalleryVideosAction(organizationId);
    if (r.ok) setVideos(r.videos);
  }, [organizationId, videosOn]);

  // Typing searches after a short pause, from the first page.
  useEffect(() => {
    const timer = setTimeout(() => void load(query, 0), query ? 120 : 0);
    return () => clearTimeout(timer);
  }, [query, load]);
  useEffect(() => void loadVideos(), [loadVideos]);

  const labelOf = (item: GalleryItem) => item.name ?? item.uses[0]?.[ar ? "nameAr" : "nameEn"] ?? (kind === "pdf" ? "PDF" : "");
  const needle = query.trim().toLowerCase();
  // Until the server answers for what was typed, narrow what is already loaded, so the list reacts at once.
  const visible = needle && loadedQuery !== query ? items.filter((i) => `${labelOf(i)} ${i.uses.map((u) => `${u.nameAr} ${u.nameEn}`).join(" ")}`.toLowerCase().includes(needle)) : items;
  const sorted = sort === "oldest" ? [...visible].reverse() : visible;
  const usableVideos = videos.filter((v) => v.state !== "failed" && v.review?.status !== "rejected" && (!needle || v.title.toLowerCase().includes(needle)));
  const showImages = kind === "pdf" || filter !== "videos";
  const showVideos = videosOn && filter !== "images";
  const manage = kind === "image";

  // What the preview pages through, in the order the grid shows it: videos first, then the images.
  type Slide = { key: string; kind: "image"; url: string; name: string } | { key: string; kind: "video"; video: ManagedVideo };
  const slides: Slide[] = kind === "pdf" ? [] : [
    ...(showVideos ? usableVideos.map((v): Slide => ({ key: `v-${v.id}`, kind: "video", video: v })) : []),
    ...(showImages ? sorted.flatMap((i): Slide[] => (i.url ? [{ key: i.id, kind: "image", url: i.url, name: labelOf(i) }] : [])) : []),
  ];
  const at = preview === null ? -1 : slides.findIndex((x) => x.key === preview);
  const slide = at >= 0 ? slides[at] : null;
  // Pages are physical: the left button is "next" in a right-to-left screen, where reading runs leftwards.
  const step = (by: number) => { if (slides.length > 1 && at >= 0) setPreview(slides[(at + by + slides.length) % slides.length]!.key); };
  const stepRef = useRef(step);
  useEffect(() => { stepRef.current = step; });
  useEffect(() => {
    if (preview === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        stepRef.current((e.key === "ArrowLeft") === ar ? 1 : -1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setPreview(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [preview, ar]);
  const hasMore = showImages && items.length < total && loadedQuery === query;

  // The next page loads when the end of the list scrolls into view.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMore || loading) return;
    const watcher = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) void load(query, items.length); }, { root: scroller.current, rootMargin: "160px" });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, [hasMore, loading, load, query, items.length]);

  const toggle = (item: GalleryItem) =>
    setChosen((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) next.delete(item.id);
      else if (next.size < max) next.set(item.id, item);
      return next;
    });
  const allChosen = showImages && visible.length > 0 && visible.every((i) => chosen.has(i.id));
  const toggleAll = () =>
    setChosen(() => {
      const next = new Map<string, GalleryItem>();
      if (!allChosen) for (const item of visible) if (next.size < max) next.set(item.id, item);
      return next;
    });

  const accept = kind === "pdf" ? MARKETPLACE_PDF_TYPE : [...ACCEPTED_IMAGE_TYPES, ...(videosOn ? UPLOAD_VIDEO_TYPES : [])].join(",");

  // Each file gets its own card with a progress bar, sent one after another; a finished file joins the list.
  const upload = async (files: FileList | File[]) => {
    const batch = queue.add(Array.from(files));
    if (batch.length === 0) return;
    setError(null);
    for (const entry of batch) {
      queue.patch(entry.id, { status: "uploading", percent: 0, error: undefined });
      const percent = (p: number) => queue.patch(entry.id, { percent: p });
      let code: string | null = null;
      if (entry.file.type.startsWith("video/")) {
        if (!videosOn) code = "file_type_invalid";
        else {
          try {
            const videoId = await uploadVideo({ file: entry.file, title: entry.file.name.slice(0, 120), scope: "marketplace", organizationId, onProgress: (f) => percent(Math.round(f * 100)), signal: new AbortController().signal });
            queue.patch(entry.id, { remote: { kind: "video", id: videoId } });
          } catch (failure) {
            code = failure instanceof UploadFailure && failure.code === "size" ? "video_too_large" : failure instanceof UploadFailure && failure.code === "type" ? "file_type_invalid" : "video_upload_failed";
          }
        }
      } else if (kind === "pdf") {
        const r = await uploadGalleryPdf(organizationId, entry.file, percent);
        code = "code" in r ? r.code : null;
        if (!("code" in r)) queue.patch(entry.id, { remote: { kind: "file", id: r.fileId } });
      } else {
        const [failure] = await uploadGalleryImages(organizationId, [entry.file], undefined, percent, (_file, fileId) => queue.patch(entry.id, { remote: { kind: "file", id: fileId } }));
        code = failure ? failure.code : null;
      }
      if (code) queue.patch(entry.id, { status: "failed", error: t(errorKey(code)) });
      else queue.patch(entry.id, { status: "done", percent: 100 });
      if (!code) await Promise.all([load(query, 0), loadVideos()]);
    }
  };

  /** The trash of a finished card takes the file back out of the gallery; the card of a refused or running file is only removed. */
  const dismissUpload = async (id: number) => {
    const entry = queue.items.find((u) => u.id === id);
    if (entry?.status === "done" && entry.remote) {
      const remote = entry.remote;
      queue.patch(id, { status: "uploading", percent: 100 });
      const ok = remote.kind === "file"
        ? (await deleteGalleryFilesAction([remote.id])).ok
        : (await fetch(`/api/video/${remote.id}`, { method: "DELETE", credentials: "same-origin" }).catch(() => null))?.ok === true;
      if (!ok) {
        queue.patch(id, { status: "done" });
        return setError(t(errorKey("unexpected")));
      }
      setChosen((prev) => { const next = new Map(prev); next.delete(remote.id); return next; });
      setChosenVideo((current) => (current === remote.id ? null : current));
      await Promise.all([load(query, 0), loadVideos()]);
    }
    queue.dismiss(id);
  };

  const rename = async (item: GalleryItem, name: string) => {
    setEditing(null);
    const clean = name.trim();
    if ((item.name ?? "") === clean) return;
    const r = await setGalleryFileNameAction(item.id, clean);
    if (!r.ok) return setError(t(errorKey(r.code)));
    setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, name: clean || null } : x)));
  };

  const renameVideo = async (video: ManagedVideo, title: string) => {
    setEditingVideo(null);
    const clean = title.trim().slice(0, 120);
    if (!clean || clean === video.title) return;
    const res = await fetch(`/api/video/${video.id}`, { method: "PATCH", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: clean }) }).catch(() => null);
    if (!res?.ok) return setError(t(errorKey("unexpected")));
    await loadVideos();
  };

  const doRemove = async () => {
    if (!removing) return;
    setRemoveBusy(true);
    const ok = removing.kind === "file"
      ? (await deleteGalleryFilesAction([removing.item.id])).ok
      : (await fetch(`/api/video/${removing.video.id}`, { method: "DELETE", credentials: "same-origin" }).catch(() => null))?.ok === true;
    setRemoveBusy(false);
    if (!ok) setError(t(errorKey("unexpected")));
    const gone = removing.kind === "file" ? removing.item.id : removing.video.id;
    setChosen((prev) => { const next = new Map(prev); next.delete(gone); return next; });
    setChosenVideo((current) => (current === gone ? null : current));
    setRemoving(null);
    await Promise.all([load(query, 0), loadVideos()]);
  };

  const confirm = async () => {
    setBusy(true);
    if (chosen.size > 0) await onPick([...chosen.values()]);
    if (chosenVideo) await onPickVideo?.(chosenVideo);
    onClose();
  };

  const title = kind === "pdf" ? t("marketplaceSeller.gallery.pickerPdfTitle") : tx("إدارة معرض الوسائط", "Manage the media gallery");
  const pill = cn(css.pill, "inline-flex items-center gap-2 rounded-pill px-4 py-2.5 text-label font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60");
  const selected = chosen.size + (chosenVideo ? 1 : 0);
  const empty = !loading && (showImages ? visible.length === 0 : true) && (showVideos ? usableVideos.length === 0 : true);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-sm pt-20 backdrop-blur-sm" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={cn(css.dialog, "relative flex h-[min(calc(100vh-6rem),52rem)] w-full max-w-5xl flex-col gap-4 overflow-hidden rounded-hero p-5 tablet:p-6")}
      >
        <div aria-hidden="true" className={cn(css.glow, "pointer-events-none absolute inset-x-0 top-0 h-24")} />
        <div className="relative flex shrink-0 items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={cn(css.iconBox, "grid h-14 w-14 shrink-0 place-items-center rounded-lg")}>
              {kind === "pdf" ? <PdfIcon className="h-9 w-8" /> : <ImageGlyph size={28} />}
            </span>
            <div className="flex flex-col">
              <h2 className="text-title font-semibold">{title}</h2>
              <p className={cn(css.muted, "text-label")}>
                {kind === "pdf" ? tx("ارفع ملفات PDF وأعد استخدامها في منتجاتك.", "Upload PDF files and reuse them across your products.") : tx("ارفع صورًا وفيديوهات لعرض منتجاتك ومساحتك ومشاريعك.", "Upload images and videos to show your products, spaces and projects.")}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t("marketplaceSeller.gallery.cancel")} className={cn(css.iconBtn, "grid h-10 w-10 shrink-0 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="relative flex shrink-0 flex-wrap items-center gap-3">
          <label className={cn(css.search, "flex min-w-56 flex-1 items-center gap-2 rounded-pill px-4")}>
            <Search size={18} aria-hidden="true" className={cn(css.muted, "shrink-0")} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t(kind === "pdf" ? "marketplaceSeller.gallery.searchPdf" : "marketplaceSeller.gallery.search")}
              aria-label={t("marketplaceSeller.gallery.search")}
              className="h-11 w-full bg-transparent text-body focus:outline-none"
            />
          </label>
          <button type="button" className={pill} onClick={() => input.current?.click()} disabled={queue.busy}>
            <CloudUpload size={18} aria-hidden="true" />
            {queue.busy ? tx("جارٍ الرفع…", "Uploading…") : tx("رفع من الجهاز", "Upload from device")}
          </button>
          {visible.length > 0 && showImages ? (
            <button type="button" className={pill} onClick={toggleAll}>
              {allChosen ? t("marketplaceSeller.gallery.clearSelection") : t("marketplaceSeller.gallery.selectAll")}
            </button>
          ) : null}
        </div>

        {error ? <p role="alert" className={cn(css.err, "relative shrink-0 text-label")}>{error}</p> : null}

        <div ref={scroller} className={cn(css.scroll, "relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pe-1")}>
          <div className={cn("grid gap-4", queue.items.length > 0 && "desktop:grid-cols-2")}>
            <UploadQueue items={queue.items} onDismiss={(id) => void dismissUpload(id)} doneRemoveLabel={tx("حذف من المعرض", "Delete from the gallery")} />
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}
              className={cn("flex min-h-52 flex-col items-center justify-center gap-2.5 rounded-hero border-2 border-dashed p-5 text-center transition-colors", dragging ? css.dropActive : css.drop)}
            >
              {kind === "pdf" ? (
                <PdfIcon className="h-20 w-[4.5rem]" />
              ) : (
                <span aria-hidden="true" className="relative h-20 w-28">
                  <span className={cn(css.pdfArt, "absolute start-1 top-3 grid h-16 w-16 -rotate-6 place-items-center rounded-md")}><ImageGlyph size={30} /></span>
                  <span className={cn(css.pdfArt, "absolute end-1 top-0 grid h-16 w-16 rotate-6 place-items-center rounded-md")}><Play size={28} /></span>
                </span>
              )}
              <p className="text-title font-semibold">{kind === "pdf" ? tx("اسحب وأفلت ملف PDF هنا", "Drag and drop a PDF here") : tx("اسحب وأفلت الصور والفيديوهات هنا", "Drag and drop images and videos here")}</p>
              <p className={cn(css.muted, "text-body")}>{tx("أو اختر ملفات من جهازك", "or choose files from your device")}</p>
              <button
                type="button"
                onClick={() => input.current?.click()}
                disabled={queue.busy}
                className={cn(css.pick, "inline-flex items-center gap-2 rounded-pill px-8 py-2.5 text-body font-semibold transition-transform hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60")}
              >
                <CloudUpload size={18} aria-hidden="true" />
                {tx("اختر الملفات", "Choose files")}
              </button>
              <MediaChips kind={kind === "pdf" ? "pdf" : "image"} videos={kind !== "pdf"} />
              <input
                ref={input}
                type="file"
                accept={accept}
                multiple
                hidden
                onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }}
              />
            </div>
          </div>

          {manage ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div role="tablist" className="flex flex-wrap items-center gap-2">
                  {([["all", tx("الكل", "All"), total + videos.length, LayoutGrid], ["videos", tx("الفيديوهات", "Videos"), videos.length, Play], ["images", tx("الصور", "Images"), total, ImageGlyph]] as const).map(([id, label, count, Icon]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={filter === id}
                      onClick={() => setFilter(id)}
                      className={cn(filter === id ? css.chipOn : css.pill, "inline-flex items-center gap-2 rounded-pill px-5 py-2 text-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
                    >
                      <Icon size={16} aria-hidden="true" />
                      {label} <span dir="ltr" className="tabular-nums">({count})</span>
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSort(sort === "oldest" ? "newest" : "oldest")}
                    aria-label={tx("عكس الترتيب", "Reverse the order")}
                    title={sort === "oldest" ? tx("من الأقدم للأحدث", "Oldest first") : tx("من الأحدث للأقدم", "Newest first")}
                    className={cn(css.iconBtn, "grid h-8 w-8 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
                  >
                    {sort === "oldest" ? <ArrowUp size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
                  </button>
                  <Select aria-label={tx("الترتيب", "Sort")} value={sort} onChange={(e) => setSort(e.target.value as Sort)} size="compact">
                    <option value="newest">{tx("الأحدث", "Newest")}</option>
                    <option value="oldest">{tx("الأقدم", "Oldest")}</option>
                  </Select>
                </div>
              </div>
            </div>
          ) : null}

          <ul
            className={cn("grid gap-3 transition-opacity", kind === "pdf" ? "grid-cols-1 tablet:grid-cols-2 desktop:grid-cols-3" : "grid-cols-2 tablet:grid-cols-3 desktop:grid-cols-5", loading && items.length > 0 && "opacity-60")}
            aria-busy={loading}
            data-testid="gallery-items"
          >
            {loading && items.length === 0 ? [0, 1, 2, 3].map((n) => <li key={n} aria-hidden="true" className={cn(css.card, "h-40 animate-pulse rounded-lg opacity-60")} />) : null}
            {empty ? (
              <li className={cn(css.muted, "col-span-full p-3 text-body")}>{query ? t("marketplaceSeller.gallery.noResults") : t(kind === "pdf" ? "marketplaceSeller.gallery.emptyPdf" : "marketplaceSeller.gallery.empty")}</li>
            ) : null}

            {showVideos
              ? usableVideos.map((v) => {
                  const on = chosenVideo === v.id;
                  const poster = v.playback?.poster ?? recalledVideoFrame(v.id);
                  const length = minutes(v.durationSeconds);
                  return (
                    <li key={`v-${v.id}`} className={cn(css.card, "flex flex-col overflow-hidden rounded-lg", on && css.cardOn)}>
                      <button
                        type="button"
                        onClick={() => setChosenVideo(on ? null : v.id)}
                        aria-pressed={on}
                        aria-label={t("marketplaceSeller.gallery.choose", { name: v.title })}
                        className="relative flex w-full flex-col text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      >
                        <span className={cn(css.thumb, "relative grid aspect-[4/3] w-full place-items-center")}>
                          {poster ? (
                            // eslint-disable-next-line @next/next/no-img-element -- a ticketed private poster, not a static asset
                            <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
                          ) : null}
                          <span aria-hidden="true" className="relative grid h-12 w-12 place-items-center rounded-pill bg-black/55 text-white"><Play size={22} /></span>
                          {length ? <span className={cn(css.tag, "absolute start-2 bottom-2 rounded-pill px-2 py-0.5 text-label tabular-nums")} dir="ltr">{length}</span> : null}
                          <span className={cn(css.tag, "absolute end-2 bottom-2 rounded-sm px-1.5 py-0.5 text-label font-semibold")}>MP4</span>
                          <span aria-hidden="true" className={cn(on ? css.boxOn : css.box, "absolute start-2 top-2 grid h-6 w-6 place-items-center rounded-sm")}><Check size={14} /></span>
                        </span>
                        {editingVideo === v.id ? null : <span className="block truncate px-3 pt-2 text-label font-semibold" dir="auto" title={v.title}>{v.title}</span>}
                        {v.state === "ready" ? null : <span className="block truncate px-3 pb-1 text-label opacity-70">{t(`video.state.${v.state}`)}</span>}
                      </button>
                      {editingVideo === v.id ? (
                        <input
                          autoFocus
                          defaultValue={v.title}
                          maxLength={120}
                          dir="auto"
                          aria-label={t("marketplaceSeller.gallery.rename")}
                          className={cn(css.search, "mx-2 mt-2 rounded-md px-2 py-1 text-label focus:outline-none")}
                          onKeyDown={(e) => { if (e.key === "Enter") void renameVideo(v, e.currentTarget.value); if (e.key === "Escape") setEditingVideo(null); }}
                          onBlur={(e) => void renameVideo(v, e.target.value)}
                        />
                      ) : null}
                      <div className={cn(css.actions, "mt-auto flex items-center justify-between gap-1 px-2 py-2")}>
                        <button type="button" onClick={() => setEditingVideo(v.id)} className={cn(css.act, "inline-flex items-center gap-1 rounded-md px-2 py-1 text-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                          <Pencil size={14} aria-hidden="true" />{tx("تعديل", "Edit")}
                        </button>
                        <button type="button" onClick={() => setRemoving({ kind: "video", video: v })} className={cn(css.act, "inline-flex items-center gap-1 rounded-md px-2 py-1 text-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                          <Trash2 size={14} aria-hidden="true" />{tx("حذف", "Delete")}
                        </button>
                        <button type="button" onClick={() => setPreview(`v-${v.id}`)} aria-label={tx("معاينة", "Preview")} title={tx("معاينة", "Preview")} className={cn(css.act, "grid h-7 w-7 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                          <ExternalLink size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })
              : null}

            {showImages
              ? sorted.map((item) => {
                  const on = chosen.has(item.id);
                  const label = labelOf(item);
                  const locked = !on && chosen.size >= max;
                  const open = kind === "pdf" ? `${base}/marketplace/pdf/${item.id}` : item.url;
                  return (
                    <li key={item.id} className={cn(css.card, "flex flex-col overflow-hidden rounded-lg", on && css.cardOn)}>
                      <button
                        type="button"
                        onClick={() => toggle(item)}
                        disabled={locked}
                        aria-pressed={on}
                        aria-label={t("marketplaceSeller.gallery.choose", { name: label })}
                        className="relative flex w-full flex-col text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50"
                      >
                        {kind === "pdf" ? (
                          <span className="flex items-center gap-3 px-4 py-5">
                            <PdfIcon className="h-12 w-11" />
                            {editing === item.id ? null : <span className="min-w-0 flex-1 truncate text-body font-semibold" dir="auto" title={label}>{label}</span>}
                          </span>
                        ) : (
                          <span className={cn(css.thumb, "relative block aspect-[4/3] w-full overflow-hidden")}>
                            {item.url ? (
                              // eslint-disable-next-line @next/next/no-img-element -- a ticketed private URL, not a static asset
                              <img src={item.url} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />
                            ) : null}
                            <span className={cn(css.tag, "absolute end-2 bottom-2 rounded-sm px-1.5 py-0.5 text-label font-semibold")}>IMG</span>
                          </span>
                        )}
                        <span aria-hidden="true" className={cn(on ? css.boxOn : css.box, "absolute start-2 top-2 grid h-6 w-6 place-items-center rounded-sm")}><Check size={14} /></span>
                      </button>
                      {editing === item.id ? (
                        <input
                          autoFocus
                          defaultValue={item.name ?? ""}
                          placeholder={labelOf(item)}
                          maxLength={200}
                          dir="auto"
                          aria-label={t("marketplaceSeller.gallery.rename")}
                          className={cn(css.search, "mx-2 mt-2 rounded-md px-2 py-1 text-label focus:outline-none")}
                          onKeyDown={(e) => { if (e.key === "Enter") void rename(item, e.currentTarget.value); if (e.key === "Escape") setEditing(null); }}
                          onBlur={(e) => void rename(item, e.target.value)}
                        />
                      ) : kind === "pdf" ? null : (
                        <span className="block truncate px-3 pt-2 text-label font-semibold" dir="auto" title={label}>{label}</span>
                      )}
                      <div className={cn(css.actions, "mt-auto flex items-center justify-between gap-1 px-2 py-2")}>
                        <button type="button" onClick={() => setEditing(item.id)} className={cn(css.act, "inline-flex items-center gap-1 rounded-md px-2 py-1 text-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                          <Pencil size={14} aria-hidden="true" />{tx("تعديل", "Edit")}
                        </button>
                        <button type="button" onClick={() => setRemoving({ kind: "file", item })} className={cn(css.act, "inline-flex items-center gap-1 rounded-md px-2 py-1 text-label font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                          <Trash2 size={14} aria-hidden="true" />{tx("حذف", "Delete")}
                        </button>
                        {open ? (
                          kind === "pdf" ? (
                            <a href={open} target="_blank" rel="noopener noreferrer" aria-label={tx("فتح في تبويب جديد", "Open in a new tab")} title={tx("فتح في تبويب جديد", "Open in a new tab")} className={cn(css.act, "grid h-7 w-7 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                              <ExternalLink size={14} aria-hidden="true" />
                            </a>
                          ) : (
                            <button type="button" onClick={() => setPreview(item.id)} aria-label={tx("معاينة", "Preview")} title={tx("معاينة", "Preview")} className={cn(css.act, "grid h-7 w-7 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}>
                              <ExternalLink size={14} aria-hidden="true" />
                            </button>
                          )
                        ) : null}
                      </div>
                    </li>
                  );
                })
              : null}
          </ul>

          {hasMore ? (
            <div ref={sentinel} className="flex justify-center py-2">
              <button type="button" className={pill} disabled={loading} onClick={() => void load(query, items.length)}>
                {t("marketplaceSeller.gallery.loadMore", { shown: items.length, total })}
              </button>
            </div>
          ) : null}
        </div>

        {slide ? (
          <div className="absolute inset-0 z-20 grid place-items-center bg-black/70 p-4" role="presentation" onClick={() => setPreview(null)}>
            <div role="dialog" aria-modal="true" aria-label={tx("معاينة", "Preview")} onClick={(e) => e.stopPropagation()} className="relative flex max-h-full w-full max-w-3xl flex-col gap-2">
              {/* One fixed frame for every slide, so paging never makes the preview grow or shrink. */}
              <div className="relative h-[min(70vh,34rem)] w-full overflow-hidden rounded-lg bg-black">
                {slide.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a ticketed private URL, not a static asset
                  <img key={slide.key} src={slide.url} alt={slide.name} className="absolute inset-0 h-full w-full object-contain" />
                ) : slide.video.state === "ready" && slide.video.playback ? (
                  <VideoPlayer key={slide.key} fill source={slide.video.playback} title={slide.video.title} width={slide.video.width} height={slide.video.height} className="h-full w-full" labels={{ play: t("video.play", { title: slide.video.title }), unavailable: t("video.unavailable") }} />
                ) : (
                  <div className="absolute inset-0 grid place-items-center px-4 text-center text-body text-white">{t(`video.state.${slide.video.state}`)}</div>
                )}
              </div>
              <p className="truncate text-center text-label text-white" dir="auto">{slide.kind === "image" ? slide.name : slide.video.title} <span dir="ltr" className="tabular-nums opacity-70">({at + 1}/{slides.length})</span></p>
              {slides.length > 1 ? (
                <div dir="ltr" className="pointer-events-none absolute inset-x-2 top-1/2 flex -translate-y-1/2 items-center justify-between">
                  <button type="button" onClick={() => step(ar ? 1 : -1)} aria-label={ar ? tx("التالي", "Next") : tx("السابق", "Previous")} className="pointer-events-auto grid h-11 w-11 place-items-center rounded-pill bg-black/65 text-white shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                    <ChevronLeft size={22} aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => step(ar ? -1 : 1)} aria-label={ar ? tx("السابق", "Previous") : tx("التالي", "Next")} className="pointer-events-auto grid h-11 w-11 place-items-center rounded-pill bg-black/65 text-white shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                    <ChevronRight size={22} aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {removing ? (
          <div className="absolute inset-0 z-10 grid place-items-center bg-black/50 p-4" role="presentation" onClick={() => !removeBusy && setRemoving(null)}>
            <div role="alertdialog" aria-modal="true" aria-label={t("marketplaceSeller.gallery.deleteTitle")} onClick={(e) => e.stopPropagation()} className={cn(css.dialog, "flex w-full max-w-md flex-col gap-3 rounded-hero p-5")}>
              <h3 className="text-title font-semibold">{t("marketplaceSeller.gallery.deleteTitle")}</h3>
              {removing.kind === "file" && removing.item.uses.length > 0 ? (
                <>
                  <p role="alert" className={cn(css.err, "text-body")}>{t("marketplaceSeller.gallery.deleteWarning", { files: 1, products: removing.item.uses.length })}</p>
                  <ul className="flex list-disc flex-col gap-1 ps-5 text-body">
                    {removing.item.uses.map((u) => <li key={u.productId} dir="auto">{ar ? u.nameAr : u.nameEn}</li>)}
                  </ul>
                  <p className={cn(css.muted, "text-label")}>{t("marketplaceSeller.gallery.deleteHint")}</p>
                </>
              ) : (
                <p className="text-body">{removing.kind === "video" ? tx("سيُحذف الفيديو من المعرض ومن أي منتج يعرضه. لا يمكن التراجع.", "The video is deleted from the gallery and from any product that shows it. This cannot be undone.") : tx("سيُحذف هذا الملف من المعرض نهائيًا.", "This file is deleted from the gallery for good.")}</p>
              )}
              <div className="flex justify-end gap-3">
                <button type="button" className={pill} disabled={removeBusy} onClick={() => setRemoving(null)}>{t("marketplaceSeller.gallery.cancel")}</button>
                <button type="button" disabled={removeBusy} onClick={() => void doRemove()} className={cn(css.cta, "inline-flex items-center gap-2 rounded-pill px-6 py-2.5 text-body font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50")}>
                  {removeBusy ? t("marketplaceSeller.gallery.deleting") : t("marketplaceSeller.gallery.deleteEverywhere")}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        <div className={cn(css.footer, "relative flex shrink-0 flex-wrap items-center justify-between gap-3 pt-4")}>
          <p className="flex items-center gap-3 text-title" data-testid="gallery-selected">
            <span aria-hidden="true" className={cn(css.selIcon, "grid h-10 w-10 shrink-0 place-items-center rounded-md")}><FileCheck size={22} /></span>
            <span>
              {tx("تم اختيار:", "Selected:")}{" "}
              <strong className="tabular-nums" dir="ltr">{selected}</strong> {tx("من", "of")} <strong className="tabular-nums" dir="ltr">{max + (videosOn ? 1 : 0)}</strong>
            </span>
          </p>
          <div className="flex gap-3">
            <button type="button" onClick={onClose} disabled={busy} className={pill}>
              {t("marketplaceSeller.gallery.cancel")}
            </button>
            <button
              type="button"
              onClick={() => void confirm()}
              disabled={busy || selected === 0}
              className={cn(css.cta, "inline-flex items-center gap-2 rounded-pill px-7 py-2.5 text-body font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50")}
            >
              <Check size={16} aria-hidden="true" />
              {busy ? t("marketplaceSeller.gallery.adding") : tx("إضافة المحدد", "Add selected")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
