"use client";

import { BookmarkSimpleIcon, CopySimpleIcon, DotsThreeVerticalIcon, HeartIcon, PlusCircleIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { wishlistItemsAction, type WishlistItems } from "@/server/actions/marketplace-wishlist";
import type { Locale } from "../marketplace-types";
import { LazyAuthGate } from "./auth-gate-lazy";
import { MarketplaceImagesProvider, useMarketplaceImageSrc } from "./image-urls";
import { labelOf } from "./live-format";
import { ProductCard } from "./product-card";
import { rememberPlace } from "./return-to-place";
import { wishlistCopy } from "./wishlist-copy";
import { useCollections, type Collection, type CreateResult } from "./wishlist-collections";
import { useWishlist } from "./wishlist-store";
import styles from "./wishlist.module.css";

const RETURN = "/market/wishlist";

/** The «⋮» button and its small menu. Closes on an outside press or Escape. */
function MoreMenu({ label, className, children }: { label: string; className?: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    // a press in the menu must not reach the card, which opens the product
    <div ref={box} className={`${styles.more} ${className ?? ""}`} onClick={(e) => e.stopPropagation()}>
      <button type="button" className={styles.moreButton} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        <DotsThreeVerticalIcon size={20} weight="bold" aria-hidden="true" />
      </button>
      {open ? <div className={styles.menu}>{children(() => setOpen(false))}</div> : null}
    </div>
  );
}

function CardMenu({ label, locale, collections, current, onAssign, onNew, onRemove }: {
  label: string; locale: Locale; collections: readonly Collection[]; current: string | null;
  onAssign: (id: string | null) => void; onNew: () => void; onRemove: () => void;
}) {
  const t = wishlistCopy[locale];
  const [picking, setPicking] = useState(false);
  return (
    <MoreMenu label={label} className={styles.cardMore}>
      {(close) => {
        const done = (run: () => void) => () => { run(); setPicking(false); close(); };
        return picking ? (
          <>
            {collections.map((c) => (
              <button key={c.id} type="button" aria-pressed={current === c.id} onClick={done(() => onAssign(current === c.id ? null : c.id))}>
                <BookmarkSimpleIcon size={20} weight={current === c.id ? "fill" : "regular"} aria-hidden="true" />{c.name}
              </button>
            ))}
            <button type="button" onClick={done(onNew)}><PlusIcon size={20} aria-hidden="true" />{t.newName}</button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setPicking(true)}><CopySimpleIcon size={20} aria-hidden="true" />{t.addToCollection}</button>
            <button type="button" className={styles.danger} onClick={done(onRemove)}><TrashIcon size={20} aria-hidden="true" />{t.removeFromList}</button>
          </>
        );
      }}
    </MoreMenu>
  );
}

function CreateDialog({ locale, create, onClose }: { locale: Locale; create: (name: string) => CreateResult; onClose: () => void }) {
  const t = wishlistCopy[locale];
  const ref = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<keyof typeof t.collectionErrors | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const result = create(name);
    if (result === "created") onClose();
    else setError(result);
  };

  return (
    <dialog ref={ref} className={styles.dialog} aria-label={t.newName} onClose={onClose}>
      <form className={styles.newForm} onSubmit={submit}>
        <h2>{t.newName}</h2>
        <input value={name} maxLength={40} autoFocus aria-label={t.collectionName} placeholder={t.collectionName} onChange={(e) => setName(e.target.value)} />
        {error ? <p role="alert" className={styles.formError}>{t.collectionErrors[error]}</p> : null}
        <div>
          <button type="button" onClick={onClose}>{t.cancel}</button>
          <button type="submit" className={styles.cta}>{t.createIt}</button>
        </div>
      </form>
    </dialog>
  );
}

/** One row of the side list: a picture of the list, its name and how many products it holds. */
function ListTab({ name, count, image, all, active, onClick }: { name: string; count: string; image?: string | null; all?: boolean; active: boolean; onClick: () => void }) {
  const imageSrc = useMarketplaceImageSrc();
  return (
    <button type="button" className={styles.tab} aria-current={active || undefined} onClick={onClick}>
      <span className={styles.thumb} aria-hidden="true">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- media Worker / no-store proxy, as on the cards
          <img src={imageSrc(image, "card")} alt="" />
        ) : all ? <HeartIcon size={24} weight="fill" /> : <BookmarkSimpleIcon size={24} weight="fill" />}
      </span>
      <span className={styles.tabText}><strong>{name}</strong><small>{count}</small></span>
    </button>
  );
}

export function WishlistPage({ locale }: { locale: Locale }) {
  const t = wishlistCopy[locale];
  const { ready, signedIn, slugs, remove } = useWishlist();
  const { collections, create, remove: removeCollection, assign, of } = useCollections();
  const [data, setData] = useState<(WishlistItems & { asked: string[] }) | null>(null);
  const [failed, setFailed] = useState(false);
  // the dialog opens when a guest presses something, never by itself
  const [gate, setGate] = useState(false);
  // the «new collection» dialog; `slug` is the product it starts with, when opened from a card
  const [creating, setCreating] = useState<{ slug?: string } | null>(null);
  const [shown, setShown] = useState<string>("all");
  // ask again only for something not asked about yet; removing a product needs no request
  const unasked = slugs.filter((s) => !data?.asked.includes(s)).join(",");

  const load = useCallback(async (asked: string[]) => {
    setFailed(false);
    try {
      const result = await wishlistItemsAction(asked);
      setData({ ...result, asked });
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    if (ready && unasked) void load([...slugs]);
    // `unasked` stands for the slugs that matter here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, unasked, load]);

  const ask = () => {
    rememberPlace();
    setGate(true);
  };

  const active = collections.find((c) => c.id === shown);
  const found = (list: readonly string[]) => list.map((s) => data?.items.find((item) => item.slug === s)).filter((item) => item !== undefined);
  const inList = (c: Collection) => slugs.filter((s) => c.slugs.includes(s));
  const items = found(active ? inList(active) : slugs);
  const gone = data ? slugs.filter((s) => data.missing.includes(s)) : [];
  const listName = active ? active.name : t.allSaved;

  const emptyState = (
    <div className={styles.state}>
      <span className={styles.art} aria-hidden="true"><HeartIcon size={56} weight="duotone" /></span>
      <h3>{t.nothingTitle}</h3>
      <p>{t.nothingBody}</p>
      {signedIn ? (
        <Link href="/market" className={styles.cta}><PlusCircleIcon size={20} aria-hidden="true" />{t.startAdding}</Link>
      ) : (
        <button type="button" className={styles.cta} onClick={ask}><PlusCircleIcon size={20} aria-hidden="true" />{t.startAdding}</button>
      )}
    </div>
  );

  let body;
  if (failed) {
    body = <div className={styles.state} role="alert"><p>{t.failed}</p><button type="button" className={styles.cta} onClick={() => load([...slugs])}>{t.retry}</button></div>;
  } else if (!ready || (slugs.length > 0 && unasked)) {
    body = <div className={styles.state} role="status" aria-label={t.loading}>
        <span className={styles.dots} aria-hidden="true"><i /><i /><i /></span>
      </div>;
  } else if (slugs.length === 0) {
    body = emptyState;
  } else {
    body = (
      <>
        {gone.length > 0 ? (
          <p className={styles.gone}>{t.gone(gone.length)}<button type="button" onClick={() => gone.forEach(remove)}>{t.clearGone}</button></p>
        ) : null}
        {active && items.length === 0 ? <p className={styles.softState}>{t.emptyCollection}</p> : null}
        <ul className={styles.grid}>
          {items.map((item) => (
            <li key={item.slug}>
              <ProductCard
                item={item}
                locale={locale}
                action={
                  <CardMenu
                    label={t.options(labelOf(item, locale))}
                    locale={locale}
                    collections={collections}
                    current={of(item.slug)}
                    onAssign={(id) => assign(item.slug, id)}
                    onNew={() => setCreating({ slug: item.slug })}
                    onRemove={() => (active ? assign(item.slug, null) : remove(item.slug))}
                  />
                }
              />
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.headRow}>
        <h1 data-plain>{t.lists}</h1>
        <button type="button" className={styles.pill} onClick={() => (signedIn ? setCreating({}) : ask())}>
          <PlusIcon size={18} weight="bold" aria-hidden="true" />{t.createNew}
        </button>
      </div>
      <MarketplaceImagesProvider images={data?.images ?? {}}>
        <div className={styles.panel}>
          <ul className={styles.side}>
            <li>
              <ListTab all name={t.allSaved} count={t.count(slugs.length)} image={found(slugs)[0]?.image_id} active={!active} onClick={() => setShown("all")} />
            </li>
            {collections.map((c) => (
              <li key={c.id}>
                <ListTab name={c.name} count={t.count(inList(c).length)} image={found(inList(c))[0]?.image_id} active={active?.id === c.id} onClick={() => setShown(c.id)} />
              </li>
            ))}
          </ul>
          <section className={styles.content} aria-label={listName}>
            {/* re-keyed per list, so the fade plays on every switch */}
            <div key={active?.id ?? "all"} className={styles.swap}>
            <div className={styles.contentHead}>
              <h2>{listName}</h2>
              {active ? (
                <MoreMenu label={t.options(active.name)}>
                  {(close) => (
                    <button type="button" className={styles.danger} onClick={() => { close(); removeCollection(active.id); setShown("all"); }}>
                      <TrashIcon size={20} aria-hidden="true" />{t.deleteList}
                    </button>
                  )}
                </MoreMenu>
              ) : null}
            </div>
            {body}
            </div>
          </section>
        </div>
      </MarketplaceImagesProvider>
      {creating && signedIn ? <CreateDialog locale={locale} create={(name) => create(name, creating.slug)} onClose={() => setCreating(null)} /> : null}
      {gate && !signedIn ? <LazyAuthGate locale={locale} returnTo={RETURN} reason="account" onClose={() => setGate(false)} /> : null}
    </div>
  );
}
