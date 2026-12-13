"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Cropper, { type Area } from "react-easy-crop";
import { useI18n } from "@/lib/i18n/context";
import { Button } from "@/components/ui/controls";
import { InlineError, InlineSuccess } from "@/components/ui/primitives";
import { CameraIcon, StorefrontIcon } from "@/components/ui/icons";
// the cover band and the round photo over it are the engineer profile header's own classes, so a showroom looks the same
import "@/features/engineer/profile-completion.css";
import { uploadWithGrant } from "@/lib/storage/browser-upload";
import { encodeCanvasWithin, ImagePrepareError } from "@/lib/media/resize-image";
import {
  ORGANIZATION_COVER_HEIGHT_PX,
  ORGANIZATION_COVER_WIDTH_PX,
  ORGANIZATION_IMAGE_ALLOWED_TYPES,
  ORGANIZATION_IMAGE_MAX_BYTES,
  ORGANIZATION_IMAGE_OUTPUT_PX,
  ORGANIZATION_IMAGE_OUTPUT_TYPE,
  validateOrganizationImageFile,
} from "@/lib/storage/organization-image-assets";
import {
  confirmOrganizationCoverUploadAction,
  confirmOrganizationImageUploadAction,
  removeOrganizationCoverAction,
  removeOrganizationImageAction,
  requestOrganizationCoverUploadAction,
  requestOrganizationImageUploadAction,
} from "@/server/actions/organization-image";

/**
 * Renders the chosen area of the source image into a fixed-size asset (640 px square for the logo, 1600 x 400 for the cover). WebP
 * where the browser can encode it — which keeps a logo's transparency — else PNG
 * for alpha-capable sources and JPEG (on white) for opaque ones.
 */
async function cropToBlob(src: string, area: Area, sourceType: string, width: number, height: number): Promise<Blob> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new ImagePrepareError("decode"));
    img.src = src;
  });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImagePrepareError("canvas");
  const opaque = sourceType === "image/jpeg";
  if (opaque) {
    // Only a JPEG source can become a JPEG; the fill is pixel data under it, not a themed colour.
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
  }
  ctx.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, width, height);
  return encodeCanvasWithin(canvas, 0.9, opaque ? ORGANIZATION_IMAGE_OUTPUT_TYPE : "image/png", ORGANIZATION_IMAGE_MAX_BYTES);
}

/**
 * The Showroom's business profile image: select -> crop (square) -> upload -> confirm, or remove. Same
 * pending->ready ownership model as the personal avatar, but a different bucket, table and permission
 * (org.manage on THIS organization). `canManage` only decides what chrome is drawn; the database refuses
 * everyone else. Members who cannot manage see the image without controls.
 */
export function OrganizationImageField({ orgId, imageUrl, canManage, kind = "logo", layout = "default" }: { orgId: string; imageUrl: string | null; canManage: boolean; kind?: "logo" | "cover"; layout?: "default" | "banner" | "avatar" }) {
  const { t } = useI18n();
  const cover = kind === "cover";
  // the cover has its own wording for what differs; everything else (save, cancel, errors, zoom) is shared with the logo
  const own = new Set(["label", "add", "change", "removeConfirm", "cropTitle", "saved", "removed", "hint"]);
  const k = (name: string) => `showroomSettings.${cover && own.has(name) ? "cover" : "image"}.${name}`;
  const tid = cover ? "organization-cover" : "organization-image";
  const [width, height] = cover ? [ORGANIZATION_COVER_WIDTH_PX, ORGANIZATION_COVER_HEIGHT_PX] : [ORGANIZATION_IMAGE_OUTPUT_PX, ORGANIZATION_IMAGE_OUTPUT_PX];
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [sourceType, setSourceType] = useState("image/jpeg");
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [area, setArea] = useState<Area | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => () => {
    if (source) URL.revokeObjectURL(source);
  }, [source]);

  const reset = useCallback(() => {
    setSource(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setArea(null);
    if (inputRef.current) inputRef.current.value = "";
  }, []);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setNotice(null);
    const file = e.target.files?.[0];
    if (!file) return;
    const valid = validateOrganizationImageFile(file);
    if (!valid.ok) {
      setError(t(valid.code));
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setSourceType(file.type);
    setSource(URL.createObjectURL(file));
  };

  const onSave = async () => {
    if (!source || !area) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await cropToBlob(source, area, sourceType, width, height);
      const ticket = await (cover ? requestOrganizationCoverUploadAction : requestOrganizationImageUploadAction)(orgId, blob.type, blob.size);
      if (!ticket.ok) throw new Error(ticket.code);
      await uploadWithGrant(ticket.grant, blob, { namespace: "organization", key: ticket.key });
      const confirmed = await (cover ? confirmOrganizationCoverUploadAction : confirmOrganizationImageUploadAction)(ticket.key);
      if (!confirmed.ok) throw new Error(confirmed.code);
      reset();
      setNotice(t(k("saved")));
      router.refresh();
    } catch (e) {
      // A photo this device could not crop or fit is named as such, not reported as a failed upload.
      setError(t(e instanceof ImagePrepareError ? "showroomSettings.image.errorPrepare" : "showroomSettings.image.errorUpload"));
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async () => {
    setBusy(true);
    setError(null);
    const result = await (cover ? removeOrganizationCoverAction : removeOrganizationImageAction)(orgId);
    setBusy(false);
    setConfirmRemove(false);
    if (!result.ok) {
      setError(t("showroomSettings.image.errorRemove"));
      return;
    }
    setNotice(t(k("removed")));
    router.refresh();
  };

  const banner = layout === "banner";
  const avatar = layout === "avatar";
  const label = t(k("label"));
  const fileInput = (
    <input ref={inputRef} type="file" accept={ORGANIZATION_IMAGE_ALLOWED_TYPES.join(",")} className="sr-only" id={`${tid}-input`} data-testid={`${tid}-input`} onChange={onPick} />
  );
  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={busy}>
        {imageUrl ? t(k("change")) : t(k("add"))}
      </Button>
      {imageUrl && !confirmRemove ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmRemove(true)} disabled={busy} data-testid={`${tid}-remove`}>
          {t("showroomSettings.image.remove")}
        </Button>
      ) : null}
    </div>
  );
  const confirm = confirmRemove ? (
    <div className="flex flex-wrap items-center gap-2 text-label text-fg-secondary" role="alertdialog" aria-label={t(k("removeConfirm"))}>
      <span>{t(k("removeConfirm"))}</span>
      <Button type="button" variant="danger" size="sm" onClick={onRemove} disabled={busy} data-testid={`${tid}-remove-confirm`}>
        {t("showroomSettings.image.removeYes")}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmRemove(false)} disabled={busy}>
        {t("showroomSettings.image.cancel")}
      </Button>
    </div>
  ) : null;
  const hint = <p className="max-w-xs text-label text-fg-muted">{t(k("hint"))}</p>;
  // the picture itself: a square for the default, the engineer profile's cover band, or its round photo with the camera badge
  const defaultShape = cover ? "h-24 w-96 max-w-full rounded-md" : "h-24 w-24 rounded-md";
  const preview = imageUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not a static asset
    <img
      src={imageUrl}
      alt={banner ? "" : label}
      width={banner ? 1600 : avatar ? 136 : cover ? 384 : 96}
      height={banner ? 144 : avatar ? 136 : 96}
      decoding="async"
      className={banner ? "engineer-cover-img" : avatar ? "engineer-basics-avatar object-cover" : `${defaultShape} border object-cover`}
      data-testid={`${tid}-current`}
    />
  ) : banner ? (
    <div className="engineer-cover-fallback" aria-hidden="true" data-testid={`${tid}-empty`} />
  ) : (
    <span aria-hidden="true" className={avatar ? "engineer-basics-avatar text-fg-muted" : `grid place-items-center bg-surface-2 text-fg-muted ${defaultShape}`} data-testid={`${tid}-empty`}>
      <StorefrontIcon size={avatar ? 64 : 32} />
    </span>
  );

  return (
    <div className={avatar ? "flex flex-col items-center gap-sm" : "flex flex-col gap-sm"} data-testid={`${tid}-field`}>
      <span className={banner || avatar ? "sr-only" : "text-label font-medium text-fg-secondary"}>{label}</span>
      {banner ? (
        <div className="engineer-cover">
          {preview}
          {canManage ? (
            <div className="engineer-cover-button flex flex-wrap items-center gap-1.5 rounded-md">
              {fileInput}
              {buttons}
            </div>
          ) : null}
          {error && !source ? <div className="engineer-cover-error"><InlineError>{error}</InlineError></div> : null}
        </div>
      ) : avatar ? (
        <>
          <div className="relative">
            {preview}
            {canManage ? (
              <button type="button" className="engineer-basics-avatar-badge" onClick={() => inputRef.current?.click()} disabled={busy} aria-label={imageUrl ? t(k("change")) : t(k("add"))}>
                <CameraIcon size={18} />
              </button>
            ) : null}
          </div>
          {canManage ? (
            <div className="flex flex-col items-center gap-1.5">
              {fileInput}
              {buttons}
              {confirm}
              {hint}
            </div>
          ) : null}
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-md">
          {preview}
          {canManage ? (
            <div className="flex flex-col gap-1.5">
              {fileInput}
              {buttons}
              {confirm}
              {hint}
            </div>
          ) : null}
        </div>
      )}
      {banner && confirm ? confirm : null}
      {banner && canManage ? hint : null}
      {notice ? <InlineSuccess>{notice}</InlineSuccess> : null}
      {error && !source && !banner ? <InlineError>{error}</InlineError> : null}

      {source ? (
        <div role="dialog" aria-modal="true" aria-labelledby={`${tid}-crop-title`} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-md">
          <div className="flex w-full max-w-md flex-col gap-md rounded-lg bg-surface p-md shadow-lg">
            <h2 id={`${tid}-crop-title`} className="text-title text-fg">{t(k("cropTitle"))}</h2>
            <div className="relative h-72 w-full overflow-hidden rounded-md bg-surface-2" data-testid={`${tid}-cropper`}>
              <Cropper
                image={source}
                crop={crop}
                zoom={zoom}
                aspect={width / height}
                cropShape="rect"
                showGrid={false}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={(_, pixels) => setArea(pixels)}
              />
            </div>
            <label className="flex items-center gap-sm text-label text-fg-secondary">
              {t("showroomSettings.image.zoom")}
              <input type="range" min={1} max={3} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1" aria-label={t("showroomSettings.image.zoom")} />
            </label>
            {error ? <InlineError>{error}</InlineError> : null}
            <div className="flex justify-end gap-sm">
              <Button type="button" variant="ghost" onClick={reset} disabled={busy}>{t("showroomSettings.image.cancel")}</Button>
              <Button type="button" onClick={onSave} disabled={busy || !area} data-testid={`${tid}-save`}>
                {busy ? t("showroomSettings.image.saving") : t("showroomSettings.image.save")}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
