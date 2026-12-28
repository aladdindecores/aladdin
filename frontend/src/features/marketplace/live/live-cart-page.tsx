"use client";

import { marketplaceImageSrc } from "@/lib/storage/marketplace-images";
import { useMarketplaceImageSrc } from "./image-urls";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/ui/controls";
import {
  ChevronLeftIcon, ChevronRightIcon, MapPinIcon,
  ShieldIcon, StorefrontIcon, TrashIcon, TruckIcon,
} from "@/components/ui/icons";
import { useI18n } from "@/lib/i18n/context";
import { placeLabel, toBuyerPlace, type SavedAddress } from "@/features/marketplace/addresses/address-model";

import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { quoteMarketplaceCartAction } from "@/server/actions/marketplace-cart";
import { cartCopy } from "../marketplace-cart-copy";
import { useCardOpening } from "./card-opening";
import { CartSignInModal } from "./cart-signin-modal";
import { useRecentCards } from "../home/use-recent-cards";
import { dismissCartNotice, useCartNotice, useCartViewer } from "./viewer-context";
import type { Locale } from "../marketplace-types";
import { deliveryDependsOnQty, priceCart, type PricedLine, type ReceivingMethod } from "./cart-math";
import { liveCartCopy } from "./live-cart-copy";
import { PriceParts, ProductCard } from "./product-card";
import { Shelf } from "./product-shelf";
import { useLiveCart } from "./live-cart-store";
import { fmtEgp, fmtNum, liveCopy } from "./live-copy";
import { attributeSwatch, attributeText, labelOf } from "./live-format";
import { CART_MAX_QTY, type CartQuote, type PublicCard } from "./public-contract";
import styles from "../marketplace-cart.module.css";

/** What a quote was asked for: the products and place, the quantities, and whether those quantities set the delivery price. */
type QuotedFor = { place: string; quantities: string; byQty: boolean };

/** Typing a quantity asks for one new price, not one per key press. */
const QTY_WAIT_MS = 350;

type QuoteStatus = "idle" | "loading" | "ready" | "failed";

/** What a recently viewed tile shows. */
type ShelfCard = { slug: string; name: string; imageId?: string | null; priceEgp: number | null };

function Suggestion({ card, locale }: { card: ShelfCard; locale: Locale }) {
  const imageSrc = useMarketplaceImageSrc();
  const t = liveCopy[locale];
  const { name, priceEgp: price } = card;
  const { link: openingLink, ...opening } = useCardOpening(locale);
  return (
    <article className={`${styles.sugg} ${opening.className}`} onClick={opening.onClick}>
      {opening.overlay}
      <Link href={`/market/${card.slug}/p`} className={styles.suggMedia} aria-label={name}>
        {card.imageId ? (
          // eslint-disable-next-line @next/next/no-img-element -- no-store media proxy
          <img src={imageSrc(card.imageId, "card")} alt="" loading="lazy" decoding="async" className={styles.cover} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : null}
        {opening.probe}
      </Link>
      <div className={styles.suggBody}>
        <h3><Link href={`/market/${card.slug}/p`} ref={openingLink}>{name}{opening.probe}</Link></h3>
        <div className={styles.suggFoot}>
          <span className={styles.suggPrice}>
            {price === null ? <strong>—</strong> : <PriceParts value={price} locale={locale} />}
          </span>
          <Link href={`/market/${card.slug}/p`} className={styles.suggCart} aria-label={`${t.viewProduct}: ${name}`}>
            {opening.probe}
            {locale === "ar" ? <ChevronLeftIcon size={16} aria-hidden="true" /> : <ChevronRightIcon size={16} aria-hidden="true" />}
          </Link>
        </div>
      </div>
    </article>
  );
}

/** An empty cart has nothing to base "you may also like" on, so it shows what this browser looked at instead. */
function RecentlyViewed({ title, locale }: { title: string; locale: Locale }) {
  const items = (useRecentCards()?.items ?? []).map((i) => ({
    key: i.slug,
    node: <Suggestion card={{ slug: i.slug, name: locale === "ar" ? i.name_ar : i.name_en, imageId: i.image_id, priceEgp: i.from_price_egp }} locale={locale} />,
  }));
  return <Shelf id="cart-recent-title" title={title} items={items} locale={locale} dir={locale === "ar" ? "rtl" : "ltr"} />;
}

/** Four in view and ten presses of the arrow after them. */
const SHELF_MAX = 44;

function LineRow({ line, locale, images, onQty, onRemove }: {
  line: PricedLine;
  locale: Locale;
  images: CartQuote["images"];
  onQty: (qty: number) => void;
  onRemove: () => void;
}) {
  const t = cartCopy[locale];
  const l = liveCartCopy[locale];
  const name = locale === "ar" ? line.name_ar || line.name_en : line.name_en || line.name_ar;
  const href = `/market/${line.slug}/p`;
  const max = Math.max(1, line.available);
  const trash = <TrashIcon size={18} aria-hidden="true" />;
  return (
    <li className={`${styles.item} ${line.outOfStock ? styles.itemOff : ""}`}>
      <div className={styles.itemMedia}>
        <Link href={href} className={styles.thumb} aria-label={name}>
          {line.image_id ? (
            // eslint-disable-next-line @next/next/no-img-element -- no-store media proxy
            <img src={marketplaceImageSrc(images, line.image_id, "card")} alt="" loading="lazy" decoding="async" className={styles.cover} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : null}
        </Link>
        {line.outOfStock ? null : (
          <div className={styles.stepper} role="group" aria-label={`${t.qty}: ${name}`}>
            {/* at one there is nothing to take away, so the same place removes the product */}
            {line.qty <= 1 ? (
              <button type="button" className={styles.stepTrash} aria-label={t.remove(name)} onClick={onRemove}>{trash}</button>
            ) : (
              <button type="button" aria-label={t.decrease} onClick={() => onQty(line.qty - 1)}>−</button>
            )}
            <input type="number" min={1} step={1} max={max} value={line.qty} aria-label={`${t.qty}: ${name}`}
              onChange={(e) => onQty(Number(e.target.value) || 1)} />
            <button type="button" aria-label={t.increase} disabled={line.qty >= max} onClick={() => onQty(line.qty + 1)}>+</button>
          </div>
        )}
      </div>

      <div className={styles.info}>
        <h4><Link href={href}>{name}</Link></h4>
        {line.brand ? <p className={styles.muted}>{line.brand}</p> : null}
        {/* what tells variants apart (colour, pattern …) first; long measurement lists stay on the product page */}
        <p className={styles.chips}>
          {[...line.attributes].sort((x, y) => Number(attributeSwatch(y) !== null || typeof y.value === "object") - Number(attributeSwatch(x) !== null || typeof x.value === "object")).slice(0, 2).map((a) => {
            const swatch = attributeSwatch(a);
            return (
              <span key={a.key} className={styles.chip}>
                {labelOf(a, locale)}: {swatch ? <span className={styles.dot} style={{ background: swatch }} aria-hidden="true" /> : null}
                <span>{attributeText(a, locale)}</span>
              </span>
            );
          })}
        </p>
        <p className={styles.muted}>{t.sku}: <bdi dir="ltr">{line.sku}</bdi></p>
        {line.outOfStock ? <p className={styles.lineNote} role="status">{l.outOfStockLine}</p> : null}
        {!line.outOfStock && line.qty >= line.available && line.available < CART_MAX_QTY ? (
          <p className={styles.lineNote} role="status">{l.onlyAvailable(fmtNum(line.available, locale))}</p>
        ) : null}
      </div>

      <div className={styles.itemEnd}>
        <div className={styles.itemPrice}>
          <strong>{line.outOfStock ? "—" : fmtEgp(line.lineTotalEgp, locale)}</strong>
          {line.qty > 1 ? <small>{t.colUnitPrice}: {fmtEgp(line.price_egp, locale)}</small> : null}
        </div>
        <button type="button" className={styles.trash} aria-label={t.remove(name)} onClick={onRemove}>{trash}</button>
      </div>
    </li>
  );
}

/**
 * The live guest cart. What is in it (slug + SKU + quantity) comes from this browser; every price,
 * stock level and showroom delivery fee comes from the database through a read-only quote, so the
 * page never shows a number the showrooms did not set. The checkout button opens once every showroom
 * can serve the chosen way of receiving.
 */
export function LiveCartPage({ suggestions, addresses = [] }: { suggestions: PublicCard[]; addresses?: SavedAddress[] }) {
  const { locale, dir } = useI18n();
  const t = cartCopy[locale];
  const l = liveCartCopy[locale];
  const cart = useLiveCart();
  const { setQty, remove } = cart;
  const viewer = useCartViewer();
  const notice = useCartNotice();
  const [signInOpen, setSignInOpen] = useState(false);

  const [chosen, setMethod] = useState<ReceivingMethod>("delivery");
  // a signed-in buyer starts from their saved default address; "" means "price another area"
  const initial = addresses.find((a) => a.is_default) ?? addresses[0];
  const [savedId, setSavedId] = useState(initial?.id ?? "");
  const [gov, setGov] = useState(initial ? toBuyerPlace(initial).gov : "");
  const [area, setArea] = useState(initial ? toBuyerPlace(initial).area : "");
  const pickSaved = (id: string) => {
    const picked = addresses.find((a) => a.id === id);
    const place = picked ? toBuyerPlace(picked) : { gov: "", area: "" };
    setSavedId(id);
    setGov(place.gov);
    setArea(place.area);
  };
  const [quote, setQuote] = useState<CartQuote | null>(null);
  const [status, setStatus] = useState<QuoteStatus>("idle");
  const [attempt, setAttempt] = useState(0);

  const [quotedFor, setQuotedFor] = useState<QuotedFor | null>(null);
  const answered = useRef<QuotedFor | null>(null);
  const askedPlace = useRef<string | null>(null);

  // The quote depends on WHICH products are in the cart and WHERE it goes. Quantities matter only while customers pay
  // Aladdin, when they decide the delivery size; otherwise a new quantity is priced here without asking again.
  const refsJson = JSON.stringify(cart.lines.map((x) => [x.slug, x.sku]));
  const quantities = JSON.stringify(cart.lines.map((x) => x.qty));
  const place = JSON.stringify([refsJson, gov, area]);
  useEffect(() => {
    if (!cart.ready) return;
    const qty = JSON.parse(quantities) as number[];
    const refs = (JSON.parse(refsJson) as [string, string][]).map(([slug, sku], i) => ({ slug, sku, qty: qty[i] }));
    if (refs.length === 0) {
      answered.current = null;
      askedPlace.current = null;
      setQuotedFor(null);
      setQuote(null);
      setStatus("idle");
      return;
    }
    const asking = `${place}#${attempt}`;
    const last = answered.current;
    if (last?.place === asking && (!last.byQty || last.quantities === quantities)) {
      setStatus("ready");
      return;
    }
    let cancelled = false;
    const failed = () => {
      if (!cancelled) setStatus("failed");
    };
    const ask = () => {
      askedPlace.current = asking;
      quoteMarketplaceCartAction(refs, gov || null, area || null)
        .then((q) => {
          if (cancelled) return;
          if (!q) return failed();
          answered.current = { place: asking, quantities, byQty: deliveryDependsOnQty(q) };
          setQuotedFor({ ...answered.current, place });
          setQuote(q);
          setStatus("ready");
        })
        .catch(failed);
    };
    setStatus("loading");
    const wait = askedPlace.current === asking ? setTimeout(ask, QTY_WAIT_MS) : null;
    if (wait === null) ask();
    return () => {
      cancelled = true;
      if (wait !== null) clearTimeout(wait);
    };
  }, [cart.ready, refsJson, quantities, place, gov, area, attempt]);

  // Pickup is offered only when every showroom in the cart has it; otherwise the choice is closed, says why, and delivery applies.
  const asPickup = useMemo(() => (quote ? priceCart(quote, cart.lines, "pickup") : null), [quote, cart.lines]);
  const noPickup = asPickup?.state === "pickup_unavailable" ? asPickup.blockedBy : [];
  const pickupClosed = noPickup.length > 0;
  const method: ReceivingMethod = pickupClosed ? "delivery" : chosen;
  const totals = useMemo(() => (quote ? priceCart(quote, cart.lines, method) : null), [quote, cart.lines, method]);

  // A showroom that now has fewer than the cart asked for: bring the stored quantity down to what it can supply.
  useEffect(() => {
    for (const line of totals?.lines ?? []) if (line.reduced) setQty(line.slug, line.sku, line.qty);
  }, [totals, setQty]);

  const cities = gov ? (CITIES_BY_GOVERNORATE[gov] ?? []) : [];
  // what was already in the cart when it opened is not suggested; what is added from the shelf stays put, so its "+" can turn into a stepper
  const [openedWith, setOpenedWith] = useState<string[] | null>(null);
  if (cart.ready && openedWith === null) setOpenedWith(cart.lines.map((x) => x.slug));
  const also = suggestions
    .filter((c) => !openedWith?.includes(c.slug))
    .slice(0, SHELF_MAX)
    .map((c) => ({ key: c.slug, node: <ProductCard item={c} locale={locale} /> }));
  const empty = cart.ready && cart.lines.length === 0;
  const money = (n: number | null) => (n === null ? "—" : fmtEgp(n, locale));
  const names = (list: { name: string }[]) => list.map((s) => s.name).join(locale === "ar" ? "، " : ", ");
  const itemCount = totals ? totals.lines.length + totals.unavailable.length : cart.lines.length;
  const delivery = totals?.deliveryEgp === 0 ? t.free : money(totals?.deliveryEgp ?? null);
  const pricesUnknown = method === "delivery" && totals?.deliveryEgp === null;
  // A sold-out or withdrawn item stays in the cart, marked, and blocks the order until the buyer removes it.
  const blocked = (totals?.blockingLines ?? 0) > 0;
  // The next step is possible once every showroom can serve the chosen way of receiving, something is in stock and nothing is blocked.
  // While a new quantity or place is being priced the fee on screen belongs to the old one, so the buyer waits for the new fee.
  const repricing = method === "delivery" && quotedFor !== null && quotedFor.byQty && (quotedFor.quantities !== quantities || quotedFor.place !== place);
  const onlySeller = totals?.perSeller.length === 1 ? totals.perSeller[0]! : null;
  const canContinue = Boolean(!repricing && totals && totals.state === "ok" && totals.lines.some((x) => !x.outOfStock) && !blocked);

  return (
    <div className={`${styles.page} ${styles.cartPage}`}>
      {empty ? null : <h1 className="sr-only">{t.title}</h1>}

      {notice ? (
        <p className={styles.notice} role="status">
          <span>{l.mergeNote(notice.skipped, notice.ownShowroom)}</span>
          <button type="button" className={styles.linkButton} onClick={dismissCartNotice}>{l.dismiss}</button>
        </p>
      ) : null}

      {empty ? (
        <>
          <section className={styles.emptyHero}>
            <h1 data-plain>{t.emptyTitle}</h1>
            <Image src="/landing-brand/empty-cart.webp" alt="" width={800} height={800} sizes="320px" priority className={styles.emptyArt} />
            <Link href="/market" className={styles.emptyCta}>{t.startShopping}</Link>
          </section>
          <RecentlyViewed title={t.recentlyViewed} locale={locale} />
        </>
      ) : !cart.ready || (status === "loading" && !quote) || (status === "idle" && cart.lines.length > 0) ? (
        <p className={styles.hint} role="status">{l.loading}</p>
      ) : status === "failed" && !quote ? (
        <section className={styles.empty}>
          <p role="alert">{l.quoteFailed}</p>
          <button type="button" className={styles.primary} onClick={() => setAttempt((n) => n + 1)}>{l.retry}</button>
        </section>
      ) : totals ? (
        <div className={styles.layout}>
          <div className={styles.main}>
            <section className={styles.groups} aria-labelledby="cart-items-title">
              <h2 id="cart-items-title" className="sr-only">{t.itemsTitle(itemCount)}</h2>
              {/* one card per showroom: each ships (or hands over) its own products */}
              {(quote?.sellers ?? []).map((seller) => {
                const own = totals.lines.filter((line) => line.seller === seller.index);
                if (own.length === 0) return null;
                return (
                  <section key={seller.index} className={styles.group}>
                    <h3 className={styles.groupHead} data-plain><StorefrontIcon size={18} aria-hidden="true" />{seller.name}</h3>
                    <ul className={styles.items}>
                      {own.map((line) => (
                        <LineRow
                          key={`${line.slug}\u0000${line.sku}`}
                          line={line}
                          locale={locale}
                          images={quote?.images}
                          onQty={(qty) => setQty(line.slug, line.sku, qty)}
                          onRemove={() => remove(line.slug, line.sku)}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
              {totals.unavailable.length > 0 ? (
                <div className={styles.group}>
                  <ul className={styles.items}>
                    {totals.unavailable.map((u) => (
                      <li key={`${u.slug}\u0000${u.sku}`} className={`${styles.item} ${styles.itemOff}`}>
                        <span />
                        <div className={styles.info}>
                          <h4>{u.sku}</h4>
                          <p className={styles.lineNote} role="status">{l.unavailableLine}</p>
                        </div>
                        <div className={styles.itemEnd}>
                          <button type="button" className={styles.trash} aria-label={t.remove(u.sku)} onClick={() => remove(u.slug, u.sku)}>
                            <TrashIcon size={18} aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>

            <Shelf id="cart-also-title" title={t.alsoLike} items={also} locale={locale} dir={dir} />
          </div>

          <aside className={`${styles.side} ${styles.sideFlow}`} aria-label={t.summary} aria-busy={status === "loading"}>
            <section className={styles.card}>
              <div className={styles.sumHead}>
                <h2 data-plain>{t.summary}</h2>
                <span>{t.countItems(itemCount)}</span>
              </div>
              <dl className={styles.totals}>
                <div><dt>{t.subtotal}</dt><dd>{money(totals.productsEgp)}</dd></div>
                <div>
                  <dt>{t.deliveryFee}</dt>
                  <dd>{method === "pickup" ? t.free : delivery}</dd>
                </div>
              </dl>
              <div className={styles.sumTotal}>
                <strong>{t.orderTotal}</strong>
                <strong>{pricesUnknown ? "—" : money(totals.totalEgp)}</strong>
              </div>
            </section>

            <div className={styles.actions}>
              {/* Guest: the button opens the sign-in dialog. Signed in: it goes to checkout, where the database prices and checks everything again. */}
              {canContinue && viewer.signedIn ? (
                <Link href="/market/checkout" className={styles.checkout}>
                  <ShieldIcon size={18} aria-hidden="true" />{l.continueToCheckout}
                </Link>
              ) : (
                <button type="button" className={styles.checkout} disabled={!canContinue} onClick={() => setSignInOpen(true)}>
                  <ShieldIcon size={18} aria-hidden="true" />{l.continueToCheckout}
                </button>
              )}
              {blocked ? <p className={styles.warn} role="status">{l.blockedLines}</p> : null}
            </div>
            <section className={styles.card}>
              <h2 className={styles.cardTitle} data-plain><TruckIcon size={20} aria-hidden="true" />{t.method}</h2>
              <div className={styles.methods} role="group" aria-label={t.method}>
                <label className={`${styles.method} ${method === "delivery" ? styles.methodOn : ""}`}>
                  <input type="radio" name="mp-method" checked={method === "delivery"} onChange={() => setMethod("delivery")} />
                  <span className={styles.methodText}><strong>{t.delivery}</strong><small>{t.deliveryDesc}</small></span>
                  <TruckIcon size={30} aria-hidden="true" />
                </label>
                {method === "delivery" ? (
                  <div className={styles.details}>
                    <h3><MapPinIcon size={18} aria-hidden="true" />{t.deliveryDetails}</h3>
                    {addresses.length > 0 ? (
                      <label className={styles.field}>
                        <span>{l.savedAddress}</span>
                        <Select id="mp-saved" value={savedId} onChange={(e) => pickSaved(e.target.value)}>
                          {addresses.map((a) => (
                            <option key={a.id} value={a.id}>
                              {[a.nickname, placeLabel(a, locale), a.street].filter(Boolean).join(" - ")}
                            </option>
                          ))}
                          <option value="">{l.otherArea}</option>
                        </Select>
                      </label>
                    ) : null}
                    {savedId ? null : <div className={styles.steps}>
                      <label className={`${styles.field} ${gov ? "" : styles.fieldNext}`}>
                        <span><b className={styles.stepNo} aria-hidden="true">{fmtNum(1, locale)}</b>{t.governorate}</span>
                        <Select id="mp-gov" value={gov} onChange={(e) => { setGov(e.target.value); setArea(""); }}>
                          <option value="">{l.chooseGovernorate}</option>
                          {GOVERNORATE_OPTIONS.map((g) => <option key={g.value} value={g.value}>{locale === "ar" ? g.ar : g.en}</option>)}
                        </Select>
                      </label>
                      <label className={`${styles.field} ${gov && !area ? styles.fieldNext : ""}`}>
                        <span><b className={styles.stepNo} aria-hidden="true">{fmtNum(2, locale)}</b>{t.area}</span>
                        <Select id="mp-area" value={area} disabled={!gov} onChange={(e) => setArea(e.target.value)}>
                          <option value="">{gov ? l.chooseArea : l.chooseGovernorateFirst}</option>
                          {cities.map((c) => <option key={c.value} value={c.value}>{locale === "ar" ? c.ar : c.en}</option>)}
                        </Select>
                      </label>
                    </div>}
                    <p className={styles.hint}>{l.addressAtCheckout}</p>

                    {totals.perSeller.length > 1 ? (
                      <div>
                        <p className={styles.feeRow}><span>{l.deliveryFeeByShowroom}</span></p>
                        <ul className={styles.sellerFees}>
                          {totals.perSeller.map(({ seller, feeEgp, freeOffer }) => (
                            <li key={seller.index}>
                              <span><StorefrontIcon size={14} aria-hidden="true" /><bdi>{seller.name}{freeOffer ? <small className={styles.offer}>{l.freeOffer[freeOffer]}</small> : null}</bdi></span>
                              <strong>{feeEgp === null ? l.noFee : feeEgp === 0 ? t.free : fmtEgp(feeEgp, locale)}</strong>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {totals.state === "needs_area" ? null : (
                      <p className={styles.feeRow}>
                        <span>{t.deliveryFee}{onlySeller?.freeOffer ? <small className={styles.offer}>{l.freeOffer[onlySeller.freeOffer]}</small> : null}</span>
                        <strong>{delivery}</strong>
                      </p>
                    )}
                    {totals.state === "not_available" ? (
                      <p className={styles.warn} role="status">
                        {l.showroomNoDelivery(names(totals.blockedBy))}
                        {gov && !area ? ` — ${l.chooseArea}` : ""}
                      </p>
                    ) : null}
                    {totals.state === "ok" ? <p className={styles.hint}>{t.deliveryFeeHint}</p> : null}
                  </div>
                ) : null}
                <label className={`${styles.method} ${method === "pickup" ? styles.methodOn : ""}`}>
                  <input type="radio" name="mp-method" checked={method === "pickup"} disabled={pickupClosed} onChange={() => setMethod("pickup")} />
                  <span className={styles.methodText}><strong>{t.pickup}</strong><small>{l.pickupDesc}</small></span>
                  <StorefrontIcon size={30} aria-hidden="true" />
                </label>
              </div>
              {pickupClosed ? <p className={styles.hint} role="status">{l.showroomNoPickup(names(noPickup))}</p> : null}

            </section>

            <Link href="/market" className={`${styles.linkButton} ${styles.keepShopping}`}>{t.continueShopping}</Link>
            {status === "failed" ? (
              <p className={styles.warn} role="alert">{l.quoteFailed} <button type="button" className={styles.linkButton} onClick={() => setAttempt((n) => n + 1)}>{l.retry}</button></p>
            ) : null}
          </aside>
        </div>
      ) : null}
      {signInOpen && !viewer.signedIn ? <CartSignInModal onClose={() => setSignInOpen(false)} /> : null}
    </div>
  );
}
