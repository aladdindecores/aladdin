import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LegalDocumentView } from "@/features/legal/legal-document";
import { isRefundPolicyVisible } from "@/lib/env/public-flags";

export const metadata: Metadata = { title: "Refund Policy · Aladdin" };
export const dynamic = "force-dynamic";

export default function RefundPage() {
  if (!isRefundPolicyVisible()) notFound();
  return <LegalDocumentView documentKey="refund" />;
}
