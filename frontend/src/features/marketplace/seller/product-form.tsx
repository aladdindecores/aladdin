"use client";

import { useNavBase } from "@/components/layout/workspace-nav";
import { PdfIcon } from "./pdf-icon";
import mediaCss from "./product-media.module.css";
import { useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { Button, ButtonLink, Input, LabeledField, Select, Textarea } from "@/components/ui/controls";
import { cn } from "@/lib/ui/cn";
import {
  adjustStockAction,
  attachGalleryImageAction,
  ensureDefaultLocationAction,
  publishProductAction,
  saveSellerProductAction,
  setProductPdfAction,
  setProductWarrantyAction,
  setProductUnitsAction,
  setProductAudiencesAction,
  setProductColorsAction,
  setProductVideoAction,
  clearProductVideoAction,
  type GalleryItem,
  type ProductPdf,
} from "@/server/actions/marketplace-seller";
import type { SellerProductDetail } from "@/server/queries/marketplace-seller-catalog";
import { AttributeInput } from "./attribute-input";
import { ImagesPanel } from "./images-panel";
import { QueuedImages } from "./queued-images";
import { ProductLinkField } from "./product-link-field";
import { ColorField } from "@/features/showroom-shell/products/color-swatches";
import { colorOfOptionKey, optionKeyOfColor, type ProductColor } from "@/features/showroom-shell/products/color-items";
import { MAX_IMAGES_PER_BATCH, MAX_MEDIA_SLOTS, uploadProductImages } from "./image-upload";
import { GalleryPicker } from "./gallery-picker";
import { ProductPdfSection } from "./product-pdf-section";
import { MediaCard } from "./media-card";
import { VideoTile } from "./video-tile";
import { uploadVideo } from "@/features/video/upload-engine";
import { UPLOAD_VIDEO_TYPES } from "@/lib/media/upload-limits";
import type { ManagedVideo } from "@/server/queries/videos";
import { AlignLeft, AlignRight, Award, Barcode, Boxes, Coins, Images, Layers, Link2, Package, Palette, Tag, Trash2, ShieldCheck, SlidersHorizontal, Store, Users } from "lucide-react";
import { ProductAudiencePicker } from "@/features/showroom-shell/products/product-audience-picker";
import type { ProductAudienceCode } from "@/features/showroom-shell/products/product-audiences";
import { ProductWarrantySection } from "./product-warranty-section";
import { AddStockAtMain, QuantityStepper } from "./stock-editor";
import { errorKey } from "./errors";
import { RED_FIELD } from "./red-field";
import {
  SELLING_UNITS,
  canOfferPublish,
  draftBlockingIssues,
  emptyVariant,
  fromStoredValue,
  fieldsAt,
  requiredIssues,
  toSavePayload,
  unitFor,
  unitsPayload,
  type AttrValue,
  type ProductDraft,
  type ProductTypeSchema,
  type StoreSetup,
  type VariantDraft,
} from "./form-model";
import type { UnitMap } from "../units";

const MARKETPLACE_LIST = "/showroom/marketplace/products";
const PAYMENTS = "/showroom/marketplace/payments";
const DELIVERY = "/showroom/marketplace/delivery";

function draftFrom(detail: SellerProductDetail, schema: ProductTypeSchema | undefined, units: UnitMap): ProductDraft {
  const byKey = new Map((schema?.fields ?? []).map((f) => [f.key, f]));
  const toValues = (raw: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, fromStoredValue(byKey.get(k), v, units)])) as Record<string, AttrValue>;
  return {
    id: detail.id,
    organizationId: detail.organizationId,
    typeKey: detail.productTypeKey,
    nameAr: detail.nameAr,
    nameEn: detail.nameEn,
    descriptionAr: detail.descriptionAr ?? "",
    descriptionEn: detail.descriptionEn ?? "",
    brand: detail.brand ?? "",
    externalRef: detail.externalRef ?? "",
    slug: detail.slug,
    lowStockThreshold: String(detail.publication?.lowStockThreshold ?? 5),
    units,
    attributes: toValues(detail.attributes),
    variants: detail.variants.map((v) => ({
      uid: v.id,
      id: v.id,
      sku: v.sku,
      sellingUnit: (SELLING_UNITS as readonly string[]).includes(v.selling_unit) ? (v.selling_unit as VariantDraft["sellingUnit"]) : "",
      price: v.price_egp == null ? "" : String(v.price_egp),
      status: v.status,
      attributes: toValues(v.attributes),
      initialQty: "",
    })),
  };
}

/** A form section in the same frame as the media cards: an icon tile, the title and hint, then the fields. */
function Section({ title, hint, children, id, icon }: { title: string; hint?: string; children: React.ReactNode; id?: string; icon: React.ReactNode }) {
  return (
    <MediaCard id={id} icon={icon} title={title} hint={hint}>
      {children}
    </MediaCard>
  );
}

/** A field that marks itself red while a required value is missing. */
function Req({ invalid, children }: { invalid: boolean; children: React.ReactNode }) {
  return (
    <div className={cn(invalid && RED_FIELD)} data-invalid={invalid ? "true" : undefined}>
      {children}
    </div>
  );
}

/**
 * The Marketplace product form — one component for Add and Edit.
 *
 * The DATABASE is the authority: the type's specification fields come from the taxonomy, and every save goes through
 * `marketplace_seller_product_save`, which re-checks the seller, the ownership and every value. Every condition the
 * database needs before publishing is a REQUIRED FIELD here, marked in red when missing (no readiness button, no
 * blocker list, no banner). Publishing opens by itself once the platform team approves the product.
 */
export function ProductForm({
  organizationId,
  schemas,
  product,
  units: storedUnits,
  storeSetup,
  notice,
  beforeActions,
  unified = false,
  linkCode,
  audiences: storedAudiences,
  colors: storedColors,
  video,
}: {
  organizationId: string;
  schemas: ProductTypeSchema[];
  product?: SellerProductDetail;
  /** The units stored for this product's measurement fields. */
  units?: UnitMap;
  /** Payment / delivery facts for a product that does not exist yet (a saved product carries its own). */
  storeSetup?: StoreSetup;
  notice?: string;
  /** Settings of the saved product that save on their own; shown with the other sections, above the action bar. */
  beforeActions?: ReactNode;
  /** The unified "My products" form: no price/stock/image required, no store setup or publish (listing is a separate step), plus the B2B audience. */
  unified?: boolean;
  /** The product's generated public link code (saved products): shown, read only, at the end of the basic information. */
  linkCode?: string;
  /** The colours stored for this product (unified form). */
  colors?: readonly ProductColor[];
  /** The B2B audiences stored for this product (unified form). */
  audiences?: readonly string[];
  /** The product's video and the showroom's video gallery; null while video is off. Only a saved product can use one. */
  video?: { current: ManagedVideo | null; gallery: ManagedVideo[]; position?: number | null } | null;
}) {
  const { t, locale } = useI18n();
  const base = useNavBase();
  const ar = locale === "ar";
  const router = useRouter();
  const editing = Boolean(product);
  // The unified form lives under "My products" of the caller's own module: entered once, shown to B2B first.
  const LIST = unified ? `${base}/my-products` : MARKETPLACE_LIST;
  const [audiences, setAudiences] = useState<readonly ProductAudienceCode[]>((storedAudiences ?? []) as readonly ProductAudienceCode[]);
  const [colors, setColors] = useState<ProductColor[]>([...(storedColors ?? [])]);
  const savedColors = useRef(JSON.stringify(storedColors ?? []));
  const savedAudiences = useRef(JSON.stringify([...(storedAudiences ?? [])].sort()));

  const initialSchema = schemas.find((s) => s.key === product?.productTypeKey);
  const [draft, setDraft] = useState<ProductDraft>(() =>
    product
      ? draftFrom(product, initialSchema, storedUnits ?? {})
      : {
          organizationId,
          typeKey: "",
          nameAr: "",
          nameEn: "",
          descriptionAr: "",
          descriptionEn: "",
          brand: "",
          externalRef: "",
          slug: "",
          lowStockThreshold: "5",
          attributes: {},
          variants: [emptyVariant("new-0")],
        },
  );
  const schema = useMemo(() => schemas.find((s) => s.key === draft.typeKey), [schemas, draft.typeKey]);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(notice ?? null);
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<"save" | "draft" | "publish" | null>(null);
  /** The seller pressed a button once: a new, empty form is not red before that. */
  const [attempted, setAttempted] = useState(false);
  /** New product only: images picked before the first save, uploaded right after it. */
  const [queued, setQueued] = useState<File[]>([]);
  const [uploadingQueued, setUploadingQueued] = useState<{ done: number; total: number } | null>(null);
  const [pickingFromGallery, setPickingFromGallery] = useState(false);
  /** New product only: gallery files chosen before the first save, shown in the product right after it. */
  const [queuedGallery, setQueuedGallery] = useState<GalleryItem[]>([]);
  /** New product only: the PDF chosen before the first save, attached right after it. */
  const [queuedPdf, setQueuedPdf] = useState<ProductPdf | null>(null);
  const [queuedWarranty, setQueuedWarranty] = useState<number | null>(null);

  /** The units the database holds, so a save writes them only when they changed. */
  const savedUnits = useRef(JSON.stringify(storedUnits ?? {}));
  const setUnit = (key: string, code: string) => setDraft((d) => ({ ...d, units: { ...d.units, [key]: code } }));

  const set = <K extends keyof ProductDraft>(key: K, value: ProductDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  /** An option's colour as a swatch: the product's stored colour with that key (it carries the value), else the library colour of the key. */
  const optionColor = (v: VariantDraft): ProductColor[] => {
    const key = typeof v.attributes.color === "string" ? v.attributes.color : "";
    if (!key) return [];
    return [colors.find((x) => optionKeyOfColor(x) === key) ?? colorOfOptionKey(key, locale)];
  };
  const setOptionColor = (uid: string, color: ProductColor | undefined) => {
    // The option stores the colour's KEY (the database accepts only the keys of its colour options). A legacy colour kept as it
    // is (no code, no value) is the stored key itself.
    const key = color ? (optionKeyOfColor(color) ?? (!color.hex && !color.code ? color.name : "")) : "";
    const variants = draft.variants.map((v) => (v.uid === uid ? { ...v, attributes: { ...v.attributes, color: key } } : v));
    setDraft((d) => ({ ...d, variants }));
    // The product keeps the colours its options use, with their values.
    const pool = color ? [...colors, color] : colors;
    const used = new Map<string, ProductColor>();
    for (const v of variants) {
      const k = typeof v.attributes.color === "string" ? v.attributes.color : "";
      const known = pool.find((x) => optionKeyOfColor(x) === k);
      if (k && known && !used.has(k)) used.set(k, known);
    }
    setColors([...used.values()]);
  };
  const setVariant = (uid: string, patch: Partial<VariantDraft>) =>
    setDraft((d) => ({ ...d, variants: d.variants.map((v) => (v.uid === uid ? { ...v, ...patch } : v)) }));

  const storedStock = (product?.variants ?? []).some((v) => v.status === "active" && v.stock.some((s) => s.location_active && s.available > 0));
  const confirmedImages = (product?.images ?? []).filter((i) => i.uploadState === "confirmed");
  /** Files chosen from the gallery: kept until the first save of a new product, shown at once in a saved one. No upload, no copy. */
  const addFromGallery = async (items: GalleryItem[]) => {
    if (!product) return setQueuedGallery((q) => [...q, ...items.filter((i) => !q.some((x) => x.id === i.id))]);
    for (const item of items) {
      const r = await attachGalleryImageAction(product.id, item.id);
      if (!r.ok) setError(describe(r.code, r.detail));
    }
    router.refresh();
  };
  /** A gallery video chosen before the product exists: attached right after the first save. */
  const [queuedVideo, setQueuedVideo] = useState<string | null>(null);
  const videoCount = editing ? (video?.current ? 1 : 0) : queuedVideo ? 1 : 0;
  const uploadQueuedVideo = async (file: File) => {
    try {
      setQueuedVideo(await uploadVideo({ file, title: file.name.slice(0, 120), scope: "marketplace", organizationId, onProgress: () => undefined, signal: new AbortController().signal }));
    } catch {
      setError(t(errorKey("video_upload_failed")));
    }
  };
  const attachGalleryVideo = async (videoId: string) => {
    if (!product) return;
    const r = await setProductVideoAction(product.id, videoId);
    if (!r.ok) setError(describe(r.code, r.detail));
    router.refresh();
  };
  const galleryRoom = editing ? MAX_MEDIA_SLOTS - confirmedImages.length : MAX_IMAGES_PER_BATCH - queued.length - queuedGallery.length;
  const hasImage = editing ? confirmedImages.some((i) => i.isPrimary && !i.variantId) : queued.length > 0 || queuedGallery.length > 0;
  const issues = useMemo(
    () => {
      const found = requiredIssues(draft, schema, { storedStock, hasImage, unified });
      // Who may see the product in B2B is a classification B2B buyers use: at least one audience.
      if (unified && audiences.length === 0) found.add("audiences");
      return found;
    },
    [draft, schema, storedStock, hasImage, unified, audiences],
  );
  const show = editing || attempted;
  const bad = (id: string) => show && issues.has(id);

  const setup: StoreSetup = product?.publication
    ? { paymentReady: product.publication.paymentReady, deliveryReady: product.publication.deliveryReady, deliveryMissing: storeSetup?.deliveryMissing }
    : (storeSetup ?? { paymentReady: true, deliveryReady: true });
  const setupMissing = !setup.paymentReady || !setup.deliveryReady;

  const fieldName = (key: string) => {
    const f = schema?.fields.find((x) => x.key === key);
    return f ? (ar ? f.nameAr : f.nameEn) : key;
  };

  const describe = (code: string, detail?: string) => {
    const base = t(errorKey(code));
    if (!detail) return base;
    const shown = detail.includes(":") ? detail : fieldName(detail) || detail;
    return `${base} (${shown})`;
  };

  const status = product?.status ?? "draft";
  const publication = product?.publication ?? null;
  const offerPublish = canOfferPublish(publication ? { status: publication.status, canPublish: publication.canPublish } : null);

  /** Validates every required field, then saves; `mode` decides where the seller lands afterwards. */
  const submit = (mode: "save" | "draft") => {
    setAttempted(true);
    setError(null);
    setOk(null);
    // A draft needs the product fields only; stock and a main image are conditions of publishing (owner decision, 2026-11-24).
    const blocking = mode === "draft" ? draftBlockingIssues(issues) : issues;
    if (blocking.size > 0) {
      setError(t("marketplaceSeller.form.fixRed"));
      requestAnimationFrame(() => document.querySelector("[data-invalid='true']")?.scrollIntoView({ behavior: "smooth", block: "center" }));
      return;
    }
    setAction(mode);
    startTransition(async () => {
      const r = await saveSellerProductAction(toSavePayload(draft, schema));
      if (!r.ok) {
        setError(describe(r.code, r.detail));
        setAction(null);
        return;
      }
      let audiencesFailed = false;
      if (unified && JSON.stringify([...audiences].sort()) !== savedAudiences.current) {
        const a = await setProductAudiencesAction(r.id, [...audiences]);
        if (a.ok) savedAudiences.current = JSON.stringify([...audiences].sort());
        else audiencesFailed = true;
      }
      let colorsFailed = false;
      if (unified && JSON.stringify(colors) !== savedColors.current) {
        const c = await setProductColorsAction(r.id, colors);
        if (c.ok) savedColors.current = JSON.stringify(colors);
        else colorsFailed = true;
      }
      // First quantities for NEW variants, at the main location, through the ledger.
      // Keyed by product + variant, so a retried save never enters them twice.
      const wanted = draft.variants
        .filter((v) => !v.id && Number.parseInt(v.initialQty, 10) > 0)
        .map((v) => ({ qty: Number.parseInt(v.initialQty, 10), saved: r.variants.find((s) => s.sku === v.sku.trim()) }))
        .filter((x) => x.saved);
      if (wanted.length) {
        const loc = await ensureDefaultLocationAction(organizationId);
        if (!loc.ok) {
          setError(describe(loc.code));
        } else {
          for (const w of wanted) {
            const s = await adjustStockAction({
              variantId: w.saved!.id,
              locationId: loc.locationId,
              delta: w.qty,
              key: `init-${r.id}-${w.saved!.id}`,
            });
            if (!s.ok) setError(describe(s.code, w.saved!.sku));
          }
        }
      }
      // Images picked before the product existed: upload them now that it does (the first one is the main image).
      let imageFailures = 0;
      if (!editing && queued.length) {
        setUploadingQueued({ done: 0, total: queued.length });
        let done = 0;
        const failures = await uploadProductImages(r.id, queued, (name) => {
          if (name === null) return;
          setUploadingQueued({ done: done++, total: queued.length });
        });
        imageFailures = failures.length;
        setUploadingQueued(null);
      }
      // Gallery files chosen before the product existed: show them in it now (the same stored file).
      if (!editing) {
        for (const item of queuedGallery) {
          const a = await attachGalleryImageAction(r.id, item.id);
          if (!a.ok) imageFailures += 1;
        }
      }
      if (!editing && queuedVideo) {
        const a = await setProductVideoAction(r.id, queuedVideo);
        if (!a.ok) imageFailures += 1;
      }
      if (!editing && queuedPdf) {
        const a = await setProductPdfAction(r.id, queuedPdf.fileId);
        if (!a.ok) imageFailures += 1;
      }
      if (!editing && queuedWarranty !== null) {
        const w = await setProductWarrantyAction(r.id, queuedWarranty);
        if (!w.ok) imageFailures += 1;
      }
      // The units the measurement numbers were typed in. The numbers are already saved in the standard unit.
      const units = unitsPayload(draft, schema);
      let unitsFailed = false;
      if (JSON.stringify(units) !== savedUnits.current && (editing || Object.keys(units).length)) {
        const u = await setProductUnitsAction(r.id, units);
        if (u.ok) savedUnits.current = JSON.stringify(units);
        else unitsFailed = true;
      }
      if (mode === "draft" && !imageFailures && !unitsFailed && !audiencesFailed && !colorsFailed) {
        router.push(LIST);
        return;
      }
      if (!editing) {
        router.replace(`${LIST}/${r.id}/edit?created=1${imageFailures ? `&imagesFailed=${imageFailures}` : ""}${unitsFailed ? "&unitsFailed=1" : ""}${audiencesFailed ? "&audiencesFailed=1" : ""}${colorsFailed ? "&colorsFailed=1" : ""}`);
        return;
      }
      if (audiencesFailed) setError(t("showroomProducts.audience.saveFailed"));
      else if (colorsFailed) setError(t("marketplaceSeller.form.colorsFailed"));
      else if (unitsFailed) setError(t("marketplaceSeller.form.unitsFailed"));
      else setOk(t("marketplaceSeller.saved"));
      setAction(null);
      router.refresh();
    });
  };

  const publish = () => {
    if (!product) return;
    setError(null);
    setOk(null);
    setAction("publish");
    startTransition(async () => {
      const r = await publishProductAction(product.id);
      setAction(null);
      if (!r.ok) return setError(describe(r.code));
      setOk(t("marketplaceSeller.form.published"));
      router.refresh();
    });
  };

  const productFields = fieldsAt(schema, "product");
  const variantFields = fieldsAt(schema, "variant");
  const savedVariants = (product?.variants ?? []).filter((v) => v.status === "active").map((v) => ({ id: v.id, sku: v.sku }));

  return (
    <div className={cn(mediaCss.scope, "flex flex-col gap-lg pb-4 pt-xs")}>
      {/* ---------------- Basic information (name first, then type) ---------------- */}
      <Section icon={<Package size={26} />} title={t("marketplaceSeller.form.basicInfo")}>
        <div className="grid items-start gap-md tablet:grid-cols-2">
          <Req invalid={bad("nameAr")}>
            <LabeledField label={t("marketplaceSeller.form.nameAr")} htmlFor="mp-name-ar" icon={<Tag size={15} />} required={t("marketplaceSeller.form.required")}>
              <Input id="mp-name-ar" dir="rtl" value={draft.nameAr} maxLength={200} aria-invalid={bad("nameAr")} onChange={(e) => set("nameAr", e.target.value)} />
            </LabeledField>
          </Req>
          <Req invalid={bad("nameEn")}>
            <LabeledField label={t("marketplaceSeller.form.nameEn")} htmlFor="mp-name-en" icon={<Tag size={15} />} required={t("marketplaceSeller.form.required")}>
              <Input id="mp-name-en" dir="ltr" value={draft.nameEn} maxLength={200} aria-invalid={bad("nameEn")} onChange={(e) => set("nameEn", e.target.value)} />
            </LabeledField>
          </Req>
          <LabeledField label={t("marketplaceSeller.form.descriptionAr")} htmlFor="mp-desc-ar" icon={<AlignRight size={15} />}>
            <Textarea id="mp-desc-ar" dir="rtl" rows={3} value={draft.descriptionAr} maxLength={5000} onChange={(e) => set("descriptionAr", e.target.value)} />
            <p className="text-label text-fg-muted" dir="ltr">{draft.descriptionAr.length} / 5000</p>
          </LabeledField>
          <LabeledField label={t("marketplaceSeller.form.descriptionEn")} htmlFor="mp-desc-en" icon={<AlignLeft size={15} />}>
            <Textarea id="mp-desc-en" dir="ltr" rows={3} value={draft.descriptionEn} maxLength={5000} onChange={(e) => set("descriptionEn", e.target.value)} />
            <p className="text-label text-fg-muted" dir="ltr">{draft.descriptionEn.length} / 5000</p>
          </LabeledField>
          <Req invalid={bad("type")}>
            <LabeledField label={t("marketplaceSeller.form.productType")} htmlFor="mp-type" icon={<Layers size={15} />} required={t("marketplaceSeller.form.required")}>
              <Select
                id="mp-type"
                value={draft.typeKey}
                aria-invalid={bad("type")}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    typeKey: e.target.value,
                    attributes: {},
                    variants: d.variants.map((v) => ({ ...v, attributes: {} })),
                  }))
                }
              >
                <option value="">{t("marketplaceSeller.form.chooseType")}</option>
                {schemas.map((s) => (
                  <option key={s.key} value={s.key}>
                    {ar ? s.nameAr : s.nameEn}
                  </option>
                ))}
              </Select>
            </LabeledField>
          </Req>
          <LabeledField label={t("marketplaceSeller.form.brand")} htmlFor="mp-brand" icon={<Award size={15} />}>
            <Input id="mp-brand" value={draft.brand} maxLength={80} onChange={(e) => set("brand", e.target.value)} />
          </LabeledField>
          <LabeledField
            label={t("marketplaceSeller.form.externalRef")}
            htmlFor="mp-ref"
            icon={<Barcode size={15} />}
          >
            <Input id="mp-ref" dir="ltr" value={draft.externalRef} maxLength={80} onChange={(e) => set("externalRef", e.target.value)} />
          </LabeledField>
          {linkCode ? <ProductLinkField code={linkCode} /> : null}
        </div>
      </Section>

      {/* ---------------- Dynamic specifications ---------------- */}
      <Section icon={<SlidersHorizontal size={26} />} title={t("marketplaceSeller.form.attributes")} hint={t("marketplaceSeller.form.attributesHint")}>
        {!schema ? (
          <p className="text-body text-fg-muted">{t("marketplaceSeller.form.chooseTypeFirst")}</p>
        ) : productFields.length === 0 ? (
          <p className="text-body text-fg-muted">{t("marketplaceSeller.form.noProductFields")}</p>
        ) : (
          <div className="grid gap-md tablet:grid-cols-2">
            {productFields.map((f) => (
              <AttributeInput
                key={f.key}
                field={f}
                idPrefix="mp-attr"
                invalid={bad(`attr:${f.key}`)}
                value={draft.attributes[f.key]}
                unit={unitFor(f, draft.units)}
                onUnitChange={(code) => setUnit(f.key, code)}
                onChange={(v) => set("attributes", { ...draft.attributes, [f.key]: v })}
              />
            ))}
          </div>
        )}
      </Section>

      {/* ---------------- Variants (+ stock) ---------------- */}
      <Section icon={<Boxes size={26} />} id="variants" title={t("marketplaceSeller.form.variants")} hint={t("marketplaceSeller.form.variantsHint")}>
        <div className="flex flex-col gap-md">
          {draft.variants.map((v, index) => {
            const stored = product?.variants.find((s) => s.id === v.id);
            return (
              <div key={v.uid} className={cn(mediaCss.listBox, "flex flex-col gap-md rounded-hero p-md")}>
                <div className="flex items-center justify-between gap-sm">
                  <h3 className="flex items-center gap-1.5 text-body-lg font-semibold text-fg"><Tag size={18} aria-hidden="true" className="text-accent" />{t("marketplaceSeller.form.variant", { n: index + 1 })}</h3>
                  {!v.id && draft.variants.length > 1 ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDraft((d) => ({ ...d, variants: d.variants.filter((x) => x.uid !== v.uid) }))}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                      {t("marketplaceSeller.form.removeVariant")}
                    </Button>
                  ) : null}
                </div>
                <div className="grid gap-md tablet:grid-cols-2 desktop:grid-cols-4">
                  <Req invalid={bad(`v:${v.uid}:sku`)}>
                    <LabeledField label={`${t("marketplaceSeller.form.sku")} (SKU)`} htmlFor={`mp-sku-${v.uid}`} icon={<Barcode size={15} />}>
                      <Input
                        id={`mp-sku-${v.uid}`}
                        dir="ltr"
                        value={v.sku}
                        maxLength={64}
                        aria-invalid={bad(`v:${v.uid}:sku`)}
                        onChange={(e) => setVariant(v.uid, { sku: e.target.value })}
                      />
                    </LabeledField>
                  </Req>
                  <Req invalid={bad(`v:${v.uid}:unit`)}>
                    <LabeledField label={t("marketplaceSeller.form.sellingUnit")} htmlFor={`mp-unit-${v.uid}`} icon={<Layers size={15} />}>
                      <Select
                        id={`mp-unit-${v.uid}`}
                        value={v.sellingUnit}
                        aria-invalid={bad(`v:${v.uid}:unit`)}
                        onChange={(e) => setVariant(v.uid, { sellingUnit: e.target.value as VariantDraft["sellingUnit"] })}
                      >
                        <option value="">{t("marketplaceSeller.form.chooseUnit")}</option>
                        {SELLING_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {t(`marketplaceSeller.unit.${u}`)}
                          </option>
                        ))}
                      </Select>
                    </LabeledField>
                  </Req>
                  <Req invalid={bad(`v:${v.uid}:price`)}>
                    <LabeledField label={t("marketplaceSeller.form.price")} htmlFor={`mp-price-${v.uid}`} icon={<Coins size={15} />}>
                      <Input
                        id={`mp-price-${v.uid}`}
                        dir="ltr"
                        inputMode="decimal"
                        value={v.price}
                        aria-invalid={bad(`v:${v.uid}:price`)}
                        onChange={(e) => setVariant(v.uid, { price: e.target.value.replace(/[^0-9.]/g, "") })}
                      />
                    </LabeledField>
                  </Req>
                  <LabeledField label={t("marketplaceSeller.form.variantStatus")} htmlFor={`mp-vstatus-${v.uid}`} icon={<SlidersHorizontal size={15} />}>
                    <Select
                      id={`mp-vstatus-${v.uid}`}
                      value={v.status}
                      onChange={(e) => setVariant(v.uid, { status: e.target.value as VariantDraft["status"] })}
                    >
                      <option value="active">{t("marketplaceSeller.form.active")}</option>
                      <option value="inactive">{t("marketplaceSeller.form.inactive")}</option>
                    </Select>
                  </LabeledField>
                  {variantFields.map((f) => unified && f.key === "color" ? (
                    // Each option has its own colour (library or custom); the product keeps the list of the colours its options use.
                    <Req key={f.key} invalid={bad(`v:${v.uid}:color`)}>
                      <ColorField
                        single
                        libraryOnly
                        compact
                        boxClassName={mediaCss.fieldBox}
                        colors={optionColor(v)}
                        onChange={(next) => setOptionColor(v.uid, next[0])}
                        icon={<Palette size={15} />}
                        required={f.required ? t("marketplaceSeller.form.required") : undefined}
                      />
                    </Req>
                  ) : (
                    <AttributeInput
                      key={f.key}
                      field={f}
                      idPrefix={`mp-vattr-${v.uid}`}
                      invalid={bad(`v:${v.uid}:${f.key}`)}
                      value={v.attributes[f.key]}
                      unit={unitFor(f, draft.units)}
                      onUnitChange={(code) => setUnit(f.key, code)}
                      onChange={(val) => setVariant(v.uid, { attributes: { ...v.attributes, [f.key]: val } })}
                    />
                  ))}
                </div>

                <div className="border-t pt-md">
                  {v.id && stored && stored.stock.length ? null : (
                    <h4 className="mb-sm flex items-center gap-1.5 text-label font-medium text-fg-secondary"><Package size={15} aria-hidden="true" className="text-accent" />{t("marketplaceSeller.stockEditor.title")}</h4>
                  )}
                  {!v.id ? (
                    <Req invalid={bad("stock")}>
                      <LabeledField
                        label={t("marketplaceSeller.form.initialQty")}
                        htmlFor={`mp-qty-${v.uid}`}
                      >
                        <Input
                          id={`mp-qty-${v.uid}`}
                          dir="ltr"
                          inputMode="numeric"
                          className="max-w-40"
                          value={v.initialQty}
                          aria-invalid={bad("stock")}
                          onChange={(e) => setVariant(v.uid, { initialQty: e.target.value.replace(/[^0-9]/g, "") })}
                        />
                      </LabeledField>
                    </Req>
                  ) : stored && stored.stock.length ? (
                    <div className={cn(bad("stock") && "rounded-md ring-1 ring-danger")} data-invalid={bad("stock") ? "true" : undefined}>
                      <ul className="flex flex-col gap-sm">
                        {stored.stock.map((s) => (
                          <li key={s.location_id} className="flex flex-wrap items-center justify-between gap-sm">
                            <span className="flex flex-col gap-0.5">
                              <span className="flex items-center gap-1.5 text-label font-medium text-fg-secondary"><Package size={15} aria-hidden="true" className="text-accent" />{t("marketplaceSeller.stockEditor.title")}</span>
                              <span className="text-label text-fg-muted">{ar ? s.location_name_ar : s.location_name_en}</span>
                            </span>
                            <QuantityStepper
                              variantId={stored.id}
                              level={{
                                locationId: s.location_id,
                                locationName: ar ? s.location_name_ar : s.location_name_en,
                                onHand: s.on_hand,
                                reserved: s.reserved,
                                available: s.available,
                              }}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className={cn(bad("stock") && "rounded-md ring-1 ring-danger")} data-invalid={bad("stock") ? "true" : undefined}>
                      <AddStockAtMain organizationId={organizationId} variantId={v.id} />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div>
            <Button variant="outline" onClick={() => setDraft((d) => ({ ...d, variants: [...d.variants, emptyVariant()] }))}>
              + {t("marketplaceSeller.form.addVariant")}
            </Button>
          </div>
          <Req invalid={bad("lowStock")}>
            <LabeledField label={t("marketplaceSeller.form.lowStock")} htmlFor="mp-low-stock" hint={t("marketplaceSeller.form.lowStockHint")}>
              <Input
                id="mp-low-stock"
                dir="ltr"
                inputMode="numeric"
                className="max-w-40"
                value={draft.lowStockThreshold}
                aria-invalid={bad("lowStock")}
                onChange={(e) => set("lowStockThreshold", e.target.value.replace(/[^0-9]/g, ""))}
              />
            </LabeledField>
          </Req>
          {publication && !publication.listed && status === "published" ? (
            <p role="status" className="text-label text-warning">
              {t("marketplaceSeller.form.withdrawn")}
            </p>
          ) : null}
        </div>
      </Section>

      {/* ---------------- B2B audience (unified form): who may see the product in B2B ---------------- */}
      {unified ? (
        <Section icon={<Users size={26} />} title={t("showroomProducts.audience.title")} hint={t("showroomProducts.audience.hint")}>
          <Req invalid={bad("audiences")}>
            <ProductAudiencePicker
              titledByParent
              initial={audiences}
              disabled={pending}
              onChange={setAudiences}
              error={bad("audiences") ? t("showroomProducts.audience.required") : undefined}
            />
          </Req>
        </Section>
      ) : null}

      {/* ---------------- Media: up to 5 slots, one is the main image ---------------- */}
      <MediaCard
        icon={<Images size={26} />}
        title={t("marketplaceSeller.image.title")}
        hint={t("marketplaceSeller.image.subtitle")}
      >
        <Req invalid={bad("images")}>
          <div>
          {pickingFromGallery ? (
            <GalleryPicker
              organizationId={organizationId}
              max={Math.max(galleryRoom, 0)}
              onPick={addFromGallery}
              onClose={() => setPickingFromGallery(false)}
              onPickVideo={video ? (product ? attachGalleryVideo : async (id: string) => setQueuedVideo(id)) : undefined}
            />
          ) : null}
          {product ? (
            <ImagesPanel productId={product.id} images={product.images} pendingRemovals={product.pendingRemovals.length} variants={savedVariants} onGallery={() => setPickingFromGallery(true)} galleryDisabled={pending || galleryRoom <= 0} organizationId={organizationId} videoEnabled={Boolean(video)} video={video?.current ? { id: video.current.id, poster: video.current.playback?.poster, title: video.current.title, position: video.position ?? null, onRemove: () => void (async () => { const r = await clearProductVideoAction(product.id); if (!r.ok) setError(describe(r.code, r.detail)); router.refresh(); })() } : null} />
          ) : (
            <>
              <QueuedImages
                files={queued}
                videoCount={videoCount}
                videoAccept={video ? [...UPLOAD_VIDEO_TYPES] : []}
                onVideoFile={video ? (f) => void uploadQueuedVideo(f) : undefined}
                videoTile={queuedVideo ? <VideoTile id={queuedVideo} disabled={pending} onRemove={() => setQueuedVideo(null)} /> : null}
                onChange={setQueued}
                disabled={pending}
                onGallery={() => setPickingFromGallery(true)}
                galleryDisabled={galleryRoom <= 0}
                extraCount={queuedGallery.length}
                extra={queuedGallery.length ? (
                <ul className="grid grid-cols-2 gap-sm tablet:grid-cols-3">
                  {queuedGallery.map((g) => (
                    <li key={g.id} className="relative overflow-hidden rounded-md border bg-surface">
                      {g.url ? (
                        // eslint-disable-next-line @next/next/no-img-element -- a ticketed private URL, not a static asset
                        <img src={g.url} alt={g.name ?? ""} className="aspect-square w-full object-cover" />
                      ) : null}
                      <p className="truncate px-2 py-1 text-label text-fg-muted" dir="auto">
                        {g.name ?? ""}
                      </p>
                      <button
                        type="button"
                        disabled={pending}
                        aria-label={t("marketplaceSeller.image.removeQueued", { name: g.name ?? "" })}
                        className="absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-pill bg-surface/90 text-fg-secondary hover:text-danger"
                        onClick={() => setQueuedGallery((q) => q.filter((x) => x.id !== g.id))}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              />
              {uploadingQueued ? (
                <p role="status" className="text-label text-fg-secondary">
                  {t("marketplaceSeller.image.uploadingQueued", { done: uploadingQueued.done, total: uploadingQueued.total })}
                </p>
              ) : null}
            </>
          )}
          {bad("images") ? <p className="mt-xs text-label text-danger">{t("marketplaceSeller.image.mainRequired")}</p> : null}
          </div>
        </Req>
      </MediaCard>

      {/* ---------------- The optional PDF: its own section, apart from the images ---------------- */}
      <MediaCard icon={<PdfIcon className="h-8 w-7" />} title={t("marketplaceSeller.pdf.title")} hint={t("marketplaceSeller.pdf.hint")}>
        <ProductPdfSection organizationId={organizationId} productId={product?.id} value={queuedPdf} onChange={setQueuedPdf} disabled={pending} />
      </MediaCard>

      {/* ---------------- The warranty buyers see on the product page ---------------- */}
      <Section icon={<ShieldCheck size={26} />} title={t("marketplaceSeller.warranty.title")} hint={t("marketplaceSeller.warranty.hint")}>
        <ProductWarrantySection productId={product?.id} value={queuedWarranty} onChange={setQueuedWarranty} disabled={pending} />
      </Section>

      {/* ---------------- Store setup: payment + delivery (set once for the whole store) ---------------- */}
      {!unified && setupMissing && status !== "published" ? (
        <Section icon={<Store size={26} />} title={t("marketplaceSeller.form.storeSetup")} hint={t("marketplaceSeller.form.storeSetupHint")}>
          <ul className="flex flex-col gap-sm">
            {!setup.paymentReady ? (
              <li className="flex flex-wrap items-center justify-between gap-sm rounded-md border border-danger px-md py-sm" data-invalid="true">
                <span className="text-body text-danger">{t("marketplaceSeller.form.needPayment")}</span>
                <ButtonLink href={PAYMENTS} variant="outline" size="sm">
                  {t("marketplaceSeller.form.goPayment")}
                </ButtonLink>
              </li>
            ) : null}
            {!setup.deliveryReady ? (
              <li className="flex flex-wrap items-center justify-between gap-sm rounded-md border border-danger px-md py-sm" data-invalid="true">
                {/* Name what is actually missing; the general line is only for an unknown or unread list. */}
                <span className="flex flex-col text-body text-danger">
                  {setup.deliveryMissing?.length
                    ? setup.deliveryMissing.map((code) => <span key={code}>{t(`marketplaceSeller.delivery.missing.${code}`)}</span>)
                    : t("marketplaceSeller.form.needDelivery")}
                </span>
                <ButtonLink href={DELIVERY} variant="outline" size="sm">
                  {t("marketplaceSeller.form.goDelivery")}
                </ButtonLink>
              </li>
            ) : null}
          </ul>
        </Section>
      ) : null}

      {/* ---------------- Review record + Publish (opens by itself once approved) ---------------- */}
      {!unified && publication && (status === "draft" || status === "unpublished") ? (
        <div role="status" className={cn("flex flex-wrap items-center justify-between gap-sm rounded-md border p-md", offerPublish ? "border-success/50 bg-success/10" : "bg-surface-2/40")}>
          <p className="text-body text-fg">
            <span className="font-medium">{t("marketplaceSeller.form.reviewTitle")}: </span>
            {t(`marketplaceSeller.review.${publication.reviewState}`)}
            {" · "}
            {offerPublish ? t("marketplaceSeller.form.readyToPublish") : publication.reviewState === "approved" ? t("marketplaceSeller.form.fixRed") : t("marketplaceSeller.form.awaitingApproval")}
          </p>
          {offerPublish ? (
            <Button variant="accent" onClick={publish} disabled={pending}>
              {action === "publish" ? t("marketplaceSeller.form.publishing") : t("marketplaceSeller.form.publish")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {beforeActions}

      {/* ---------------- Action bar ---------------- */}
      <div className={cn(mediaCss.card, "sticky bottom-20 z-10 flex flex-col gap-sm rounded-hero p-sm backdrop-blur tablet:bottom-2 tablet:flex-row tablet:items-center tablet:justify-between")}>
        <div className="min-w-0 text-label">
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : ok ? (
            <p role="status" className="text-success">
              {ok}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-sm">
          {product && product.status === "published" ? (
            <ButtonLink href={`/market/${product.slug}/p`} variant="ghost">
              {t("marketplaceSeller.form.preview")}
            </ButtonLink>
          ) : (
            <Button variant="ghost" disabled title={t("marketplaceSeller.form.previewUnavailable")}>
              {t("marketplaceSeller.form.preview")}
            </Button>
          )}
          {!unified && status !== "published" ? (
            <Button variant="outline" onClick={() => submit("draft")} disabled={pending}>
              {action === "draft" ? t("marketplaceSeller.form.saving") : t("marketplaceSeller.form.saveDraft")}
            </Button>
          ) : null}
          <Button variant="accent" onClick={() => submit("save")} disabled={pending}>
            {action === "save" ? t("marketplaceSeller.form.saving") : t("marketplaceSeller.form.save")}
          </Button>
        </div>
      </div>
    </div>
  );
}
