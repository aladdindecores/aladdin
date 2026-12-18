import { Button, Input, Select } from "@/components/ui/controls";

/**
 * Search, region and "verified only" for a Network page. A plain GET form: the server page reads `q`, `region` and
 * `verified` from the URL, so the result is shareable and needs no client code of its own.
 */
export function NetworkFilters({
  ar,
  defaults,
  regions,
}: {
  ar: boolean;
  defaults: { q: string; verified: boolean; region: string };
  /** Governorates that have at least one organization on this page: [key, label]. Empty = no region filter. */
  regions: readonly (readonly [string, string])[];
}) {
  const label = ar ? "بحث بالاسم" : "Search by name";
  return (
    <form method="get" role="search" className="flex flex-wrap items-end gap-sm" data-testid="network-filters">
      <label className="min-w-0 flex-1">
        <span className="sr-only">{label}</span>
        <Input name="q" defaultValue={defaults.q} maxLength={100} placeholder={`${label}…`} aria-label={label} />
      </label>
      {regions.length ? (
        <label className="flex flex-col gap-1 text-label font-medium text-fg-secondary">
          {ar ? "المنطقة" : "Region"}
          <Select name="region" defaultValue={defaults.region}>
            <option value="">{ar ? "جميع المناطق" : "All regions"}</option>
            {regions.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </Select>
        </label>
      ) : null}
      <label className="flex items-center gap-2 text-body font-medium text-fg">
        <input type="checkbox" name="verified" value="1" defaultChecked={defaults.verified} className="size-4 accent-[var(--accent-solid)]" />
        {ar ? "الموثّقة فقط" : "Verified only"}
      </label>
      <Button type="submit">{ar ? "بحث" : "Search"}</Button>
    </form>
  );
}
