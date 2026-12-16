"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useCartViewer } from "./viewer-context";

/**
 * Named groups inside the wishlist ("Living room", "Kitchen"). Kept in this browser next to the wishlist, one set per
 * account; a product is in at most one group and always stays in the wishlist itself.
 */
export type Collection = { id: string; name: string; slugs: string[] };

export const COLLECTIONS_KEY = "aladdin.marketplace.wishlist.collections.v1";
export const COLLECTIONS_MAX = 12;
export const COLLECTION_NAME_MAX = 40;
const SLUG = /^[a-z0-9-]{1,120}$/;
const ID = /^[a-z0-9-]{1,36}$/;

export const collectionsKey = (account: string) => `${COLLECTIONS_KEY}:${account}`;

const EMPTY: readonly Collection[] = Object.freeze([]);
const cache = new Map<string, readonly Collection[]>();
const listeners = new Set<() => void>();

export function parseCollections(raw: string | null): Collection[] {
  try {
    const value: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(value)) return [];
    const taken = new Set<string>();
    const out: Collection[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== "object") continue;
      const { id, name, slugs } = entry as Record<string, unknown>;
      if (typeof id !== "string" || !ID.test(id) || typeof name !== "string" || !Array.isArray(slugs)) continue;
      const clean = name.trim().slice(0, COLLECTION_NAME_MAX);
      if (!clean) continue;
      const own: string[] = [];
      for (const s of slugs) {
        if (typeof s !== "string" || !SLUG.test(s) || taken.has(s)) continue;
        taken.add(s);
        own.push(s);
      }
      out.push({ id, name: clean, slugs: own });
    }
    return out.slice(0, COLLECTIONS_MAX);
  } catch {
    return [];
  }
}

function snapshot(account: string | undefined): readonly Collection[] {
  if (!account || typeof window === "undefined") return EMPTY;
  let list = cache.get(account);
  if (!list) {
    try {
      list = parseCollections(window.localStorage.getItem(collectionsKey(account)));
    } catch {
      list = [];
    }
    cache.set(account, list);
  }
  return list;
}

function commit(account: string, next: readonly Collection[]) {
  cache.set(account, next);
  try {
    window.localStorage.setItem(collectionsKey(account), JSON.stringify(next));
  } catch {
    /* blocked storage: the groups then live for this visit only */
  }
  for (const l of listeners) l();
}

export type CreateResult = "created" | "invalid" | "exists" | "full";

export function createCollection(account: string, name: string, slug?: string): CreateResult {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean || clean.length > COLLECTION_NAME_MAX) return "invalid";
  const list = snapshot(account);
  if (list.length >= COLLECTIONS_MAX) return "full";
  if (list.some((c) => c.name.toLowerCase() === clean.toLowerCase())) return "exists";
  const first = slug && SLUG.test(slug) ? [slug] : [];
  const others = list.map((c) => ({ ...c, slugs: c.slugs.filter((s) => !first.includes(s)) }));
  commit(account, [...others, { id: crypto.randomUUID(), name: clean, slugs: first }]);
  return "created";
}

export function deleteCollection(account: string, id: string) {
  commit(account, snapshot(account).filter((c) => c.id !== id));
}

/** Puts a product in a group (or in none, with `null`), taking it out of any other. */
export function assignToCollection(account: string, slug: string, id: string | null) {
  if (!SLUG.test(slug)) return;
  commit(account, snapshot(account).map((c) => ({ ...c, slugs: c.id === id ? [...c.slugs.filter((s) => s !== slug), slug] : c.slugs.filter((s) => s !== slug) })));
}

function onStorage(e: StorageEvent) {
  if (!e.key?.startsWith(COLLECTIONS_KEY)) return;
  cache.clear();
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("storage", onStorage);
      cache.clear();
    }
  };
}

export function useCollections() {
  const { account } = useCartViewer();
  const collections = useSyncExternalStore(subscribe, () => snapshot(account), () => EMPTY);
  return useMemo(
    () => ({
      collections,
      create: (name: string, slug?: string) => (account ? createCollection(account, name, slug) : "invalid" as CreateResult),
      remove: (id: string) => { if (account) deleteCollection(account, id); },
      assign: (slug: string, id: string | null) => { if (account) assignToCollection(account, slug, id); },
      of: (slug: string) => collections.find((c) => c.slugs.includes(slug))?.id ?? null,
    }),
    [collections, account],
  );
}
