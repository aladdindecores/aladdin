import {
  normalizeActivityFilters,
  type ActivityFilterInput,
  type ActivityFilters,
} from "@/lib/activity";

type ActivitySearchState = ActivityFilterInput & { before?: string };

function buildActivityHref(base: string, filters: ActivityFilters, before?: string): string {
  const query = new URLSearchParams();
  if (filters.family) query.set("family", filters.family);
  if (filters.from) query.set("from", filters.from);
  if (filters.to) query.set("to", filters.to);
  if (before) query.set("before", before);

  const search = query.toString();
  return search ? `${base}/activity?${search}` : `${base}/activity`;
}

export function activityFilterHref(
  base: string,
  current: ActivitySearchState,
  patch: Partial<ActivityFilters>,
): string {
  const next: ActivityFilterInput = { ...normalizeActivityFilters(current) };

  for (const key of ["family", "from", "to"] as const) {
    if (!(key in patch)) continue;
    const value = patch[key];
    if (value) next[key] = value;
    else delete next[key];
  }

  // A filter change intentionally omits `before`: a cursor belongs only to the
  // exact predicate set that produced it.
  return buildActivityHref(base, normalizeActivityFilters(next));
}

export function activityPageHref(base: string, filters: ActivityFilterInput, before: string): string {
  return buildActivityHref(base, normalizeActivityFilters(filters), before);
}
