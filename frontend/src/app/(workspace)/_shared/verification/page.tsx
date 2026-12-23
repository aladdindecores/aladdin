import { notFound } from "next/navigation";
import { getPageContext } from "@/server/queries/page-context";
import { VerificationPage } from "@/features/business-verification/verification-page";

export const dynamic = "force-dynamic";

/** The verification page of a business account's own module: approval status and Verified badge, owners only. */
export default async function ModuleVerificationPage() {
  const ctx = await getPageContext();
  if (!ctx) return null;
  if (!ctx.org.capabilities.includes("org.manage")) notFound();
  return <VerificationPage supabase={ctx.supabase} org={ctx.org} locale={ctx.locale} />;
}
