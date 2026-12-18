import { Button, Input } from "@/components/ui/controls";

/**
 * Search and "verified only" for a Network page. A plain GET form: the server page reads `q` and `verified` from the URL,
 * so the result is shareable and needs no client code.
 */
export function NetworkFilters({ ar, defaults }: { ar: boolean; defaults: { q: string; verified: boolean } }) {
  const label = ar ? "بحث بالاسم" : "Search by name";
  return (
    <form method="get" role="search" className="flex flex-wrap items-end gap-sm" data-testid="network-filters">
      <label className="min-w-0 flex-1">
        <span className="sr-only">{label}</span>
        <Input name="q" defaultValue={defaults.q} maxLength={100} placeholder={`${label}…`} aria-label={label} />
      </label>
      <label className="flex items-center gap-2 text-body font-medium text-fg">
        <input type="checkbox" name="verified" value="1" defaultChecked={defaults.verified} className="size-4 accent-[var(--accent-solid)]" />
        {ar ? "الموثّقة فقط" : "Verified only"}
      </label>
      <Button type="submit">{ar ? "بحث" : "Search"}</Button>
    </form>
  );
}
