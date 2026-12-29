"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/controls";
import { Card, InlineError, InlineSuccess } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { confirmBusinessEmailAction } from "@/server/actions/business-email";
import type { ConfirmLinkResult, LinkState } from "@/server/identity/business-email";

/** The explicit confirmation of a business e-mail. The page around it wrote nothing; only the press confirms. */
export function BusinessEmailConfirm({ token, state, email, settingsHref }: { token: string; state: LinkState["state"]; email: string | null; settingsHref: string }) {
  const { t } = useI18n();
  const [result, setResult] = useState<ConfirmLinkResult | null>(null);
  const [pending, startTransition] = useTransition();

  // the press refreshes the page behind this card, which then finds the link already used: what the press answered stands
  const ended = result === "confirmed" ? null : result === "expired" || result === "invalid" ? result : state === "valid" ? null : state;
  const press = () => startTransition(async () => setResult(await confirmBusinessEmailAction(token).catch(() => "unavailable" as const)));

  if (result === "confirmed" || ended) {
    return (
      <Card className="flex flex-col gap-sm">
        {ended ? <InlineError>{t(`businessEmail.error.${ended}`)}</InlineError> : <InlineSuccess>{t("businessEmail.confirmed")}</InlineSuccess>}
        <Link href={settingsHref} className="text-label font-medium text-accent hover:underline">{t("businessEmail.back")}</Link>
      </Card>
    );
  }
  return (
    <Card className="flex flex-col gap-sm">
      <p className="text-body text-fg-secondary">{t("businessEmail.body")}</p>
      <p className="break-all text-body-lg text-fg"><bdi dir="ltr">{email}</bdi></p>
      <Button type="button" onClick={press} disabled={pending} className="self-start" data-testid="business-email-confirm-submit">{t("businessEmail.confirm")}</Button>
      {result === "unavailable" ? <InlineError>{t("businessEmail.error.unavailable")}</InlineError> : null}
    </Card>
  );
}
