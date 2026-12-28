"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/controls";
import { InlineError, InlineSuccess } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { sendBusinessEmailLinkAction } from "@/server/actions/business-email";
import type { SendLinkResult } from "@/server/identity/business-email";

/** The state of the e-mail on the business, and the button that sends its confirmation link. Sits inside another form: never submits it. */
export function BusinessEmailVerify({ orgId, confirmed }: { orgId: string; confirmed: boolean }) {
  const { t } = useI18n();
  const [result, setResult] = useState<SendLinkResult | null>(null);
  const [pending, startTransition] = useTransition();

  if (confirmed || result?.status === "confirmed") return <p className="text-label text-success">{t("buyerAddresses.phone.confirmed")}</p>;
  const send = () => startTransition(async () => setResult(await sendBusinessEmailLinkAction(orgId).catch(() => ({ status: "unavailable" as const }))));
  return (
    <div className="flex flex-col items-start gap-xs" data-testid="business-email-verify">
      <p className="text-label text-warning">{t("buyerAddresses.phone.notConfirmed")}</p>
      <Button type="button" size="sm" variant="outline" onClick={send} disabled={pending}>
        {t(pending ? "businessEmail.sending" : result?.status === "sent" ? "businessEmail.sendAgain" : "businessEmail.send")}
      </Button>
      {result?.status === "sent" ? <InlineSuccess>{t("businessEmail.sent", { email: result.email })}</InlineSuccess> : null}
      {result && result.status !== "sent" ? <InlineError>{t(`businessEmail.error.${result.status}`)}</InlineError> : null}
    </div>
  );
}
