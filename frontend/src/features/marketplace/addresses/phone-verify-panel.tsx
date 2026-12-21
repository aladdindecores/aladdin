"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/controls";
import { OtpInput } from "@/components/ui/otp-input";
import { InlineError, InlineSuccess } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import {
  startBusinessPhoneVerification, startExtraPhoneVerification, startPrimaryPhoneVerification,
  verifyBusinessPhone, verifyExtraPhone, verifyPrimaryPhone, type PhoneVerificationActionResult,
} from "@/server/actions/phone-verification";

type Stage = { name: "idle" } | { name: "sent"; challengeId: string } | { name: "done" };

/**
 * Proves the buyer's OWN account mobile through the existing phone verification authority (WhatsApp code), the same two server
 * actions the rest of the product uses. This panel owns no code, no timer and no number: it never receives or shows the code and
 * never sends the number; the server knows the account's phone. While the authority is switched off (its default) every answer is
 * "unavailable" and the panel says so plainly. A verified number flips every address that uses it, by derivation in the database.
 *
 * With `business` it proves that number for that organization, with `extra` another recipient number of the person; neither is
 * ever a sign-in number. Only the number to prove is passed (the server re-checks who may ask and never returns the code).
 */
export function PhoneVerifyPanel({ onVerified, business, extra }: {
  onVerified?: () => void;
  business?: { orgId: string; e164: string };
  extra?: { e164: string };
} = {}) {
  const { t } = useI18n();
  const router = useRouter();
  const [stage, setStage] = useState<Stage>({ name: "idle" });
  const [busy, setBusy] = useState(false);
  const codeBox = useRef<HTMLDivElement>(null);
  const [note, setNote] = useState<{ tone: "error" | "info"; key: string } | null>(null);

  function show(r: PhoneVerificationActionResult) {
    switch (r.status) {
      case "sent":
        setStage({ name: "sent", challengeId: r.challengeId });
        setNote({ tone: "info", key: "buyerAddresses.phone.sent" });
        return;
      case "verified":
      case "already_verified":
        setStage({ name: "done" });
        setNote(null);
        router.refresh();
        onVerified?.();
        return;
      case "invalid":
        setNote({ tone: "error", key: "buyerAddresses.phone.wrong" });
        return;
      case "rate_limited":
        setNote({ tone: "error", key: "buyerAddresses.phone.rateLimited" });
        return;
      default:
        setNote({ tone: "error", key: "buyerAddresses.phone.unavailable" });
    }
  }

  async function send() {
    setBusy(true);
    show(business ? await startBusinessPhoneVerification(business.orgId, business.e164)
      : extra ? await startExtraPhoneVerification(extra.e164) : await startPrimaryPhoneVerification());
    setBusy(false);
  }

  // Not a <form>: the panel sits inside other forms (the contact card), and a nested form's submit never reaches its handler there,
  // so the browser would navigate with the code in the URL. The button and the Enter key call this directly.
  async function verify() {
    // the OTP control keeps the combined digits in a hidden input named "code"; read them at submit so a corrected digit is never stale
    const code = codeBox.current?.querySelector<HTMLInputElement>('input[name="code"]')?.value ?? "";
    if (stage.name !== "sent" || !/^\d{6}$/.test(code)) {
      setNote({ tone: "error", key: "buyerAddresses.phone.wrong" });
      return;
    }
    setBusy(true);
    show(business ? await verifyBusinessPhone(business.orgId, stage.challengeId, code)
      : extra ? await verifyExtraPhone(stage.challengeId, code) : await verifyPrimaryPhone(stage.challengeId, code));
    setBusy(false);
  }

  if (stage.name === "done") return <InlineSuccess>{t("buyerAddresses.phone.done")}</InlineSuccess>;
  return (
    <div className="flex flex-col gap-sm" data-testid="phone-verify-panel">
      {stage.name === "idle" ? (
        <Button type="button" size="sm" onClick={send} disabled={busy}>{t("buyerAddresses.phone.sendCode")}</Button>
      ) : (
        <div ref={codeBox} className="flex flex-col gap-sm" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void verify(); } }}>
          <label className="text-label font-medium text-fg-secondary" htmlFor="phone-verify-code">{t("buyerAddresses.phone.codeLabel")}</label>
          <OtpInput name="code" id="phone-verify-code" autoFocus />
          <div className="flex gap-sm">
            <Button type="button" size="sm" onClick={() => void verify()} disabled={busy}>{t("buyerAddresses.phone.verify")}</Button>
            <Button type="button" variant="ghost" size="sm" onClick={send} disabled={busy}>{t("buyerAddresses.phone.resend")}</Button>
          </div>
        </div>
      )}
      {note ? (note.tone === "error" ? <InlineError>{t(note.key)}</InlineError> : <p className="text-label text-fg-secondary" role="status">{t(note.key)}</p>) : null}
    </div>
  );
}
