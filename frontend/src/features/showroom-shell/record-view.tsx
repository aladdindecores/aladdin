"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";

/**
 * Which side of a commerce record the page on screen shows ("received" request, "sent" quotation, "received" order).
 *
 * A record's address (/showroom/orders/123) is the same for its buyer and its seller, so the sidebar cannot tell from the
 * address whether it belongs under Purchasing or Sales. Only the page knows, and it says so here. The address is kept with
 * the answer so a late reader never applies it to another page.
 */
type RecordView = { pathname: string; view: string };

let current: RecordView | null = null;
const listeners = new Set<() => void>();
const publish = (next: RecordView | null) => {
  current = next;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Rendered by a record page; draws nothing. */
export function RecordViewMarker({ view }: { view: string }) {
  const pathname = usePathname();
  useEffect(() => {
    publish({ pathname, view });
    return () => publish(null);
  }, [pathname, view]);
  return null;
}

/** The location's query with the view its record page declared, unless the address already states one. */
export function useSearchWithRecordView(pathname: string, search: string): string {
  const record = useSyncExternalStore(subscribe, () => current, () => null);
  if (!record || record.pathname !== pathname) return search;
  const params = new URLSearchParams(search);
  if (!params.has("view")) params.set("view", record.view);
  return params.toString();
}
