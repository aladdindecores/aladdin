import { redirect } from "next/navigation";
import BusinessAddressesPage from "@/features/organization/business-addresses-page";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

/** `/showroom/*` also serves other business types; their addresses live under their own module. */
export default async function ShowroomAddressesPage(props: { searchParams?: Promise<{ from?: string | string[] }> } = {}) {
  const base = await moduleBase();
  if (base !== "/showroom") redirect(`${base}/addresses${(await props.searchParams)?.from === "checkout" ? "?from=checkout" : ""}`);
  return BusinessAddressesPage(props);
}
