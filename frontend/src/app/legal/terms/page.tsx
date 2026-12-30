import type { Metadata } from "next";
import { LegalDocumentView } from "@/features/legal/legal-document";
import { loadPublicPaymentRules } from "@/server/queries/marketplace-payment-rules";

export const metadata: Metadata = { title: "Terms of Service · Aladdin" };
export const dynamic = "force-dynamic";

export default async function TermsPage() {
  return <LegalDocumentView documentKey="terms" central={await loadPublicPaymentRules()} />;
}
