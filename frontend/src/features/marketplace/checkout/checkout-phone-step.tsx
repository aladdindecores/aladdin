"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/controls";
import { ShieldIcon } from "@/components/ui/icons";
import { PhoneField } from "@/components/ui/phone-field";
import { InlineError } from "@/components/ui/primitives";
import type { CanonicalPhone } from "@/lib/contact/phone";
import { useI18n } from "@/lib/i18n/context";
import { setPhoneAction } from "@/server/actions/profile-identity";
import { maskPhone } from "@/features/marketplace/addresses/address-model";
import { PhoneVerifyPanel } from "@/features/marketplace/addresses/phone-verify-panel";
import styles from "@/features/marketplace/marketplace-cart.module.css";

/** The signed-in buyer's own primary mobile, as the checkout page loaded it. */
export type CheckoutAccountPhone = { e164: string | null; verified: boolean };

const COPY = {
  en: {
    title: "Mobile number",
    add: "Your account has no mobile number. Add it, then verify it with a code to place the order.",
    save: "Save number",
    saving: "Saving…",
    verify: "Verify this number with a WhatsApp code to place the order:",
    change: "Change the number",
    otherNumber: "The chosen address uses another recipient number. Confirm it with a WhatsApp code to use it, or edit the address.",
    businessTitle: "Recipient number",
    businessVerify: "Confirm this number with a WhatsApp code to place the order:",
    businessNone: "This business has no mobile number yet. Add one to its profile, then confirm it.",
    addresses: "Edit addresses",
  },
  ar: {
    title: "رقم الموبايل",
    add: "لا يوجد رقم موبايل في حسابك. أضفه ثم وثّقه برمز لتتمكن من تأكيد الطلب.",
    save: "حفظ الرقم",
    saving: "جارٍ الحفظ…",
    verify: "وثّق هذا الرقم برمز على واتساب لتتمكن من تأكيد الطلب:",
    change: "تغيير الرقم",
    otherNumber: "العنوان المختار يستخدم رقم مستلم آخر. أكّده برمز على واتساب لتستخدمه، أو عدّل العنوان.",
    businessTitle: "رقم المستلم",
    businessVerify: "أكّد هذا الرقم برمز على واتساب لتتمكن من تأكيد الطلب:",
    businessNone: "لا يوجد رقم موبايل لهذا النشاط بعد. أضفه في ملفه ثم أكّده.",
    addresses: "تعديل العناوين",
  },
} as const;

const LINK = "text-label font-medium text-accent hover:underline";

/**
 * What the buyer still has to do about the mobile number, without leaving checkout: add one (accounts that have none), prove it
 * with the existing verification authority, or notice that the chosen address names a different number. The database decides
 * whether the order may be placed; this only asks it again (`onChanged`) after a change.
 */
export function CheckoutPhoneStep({ account, recipientPhone, onChanged, base = "/home", business = null }: {
  account: CheckoutAccountPhone | null;
  /** The account's own URL prefix: `/home` for a person, the type URL for a business. */
  base?: string;
  /** A business buyer: the number to confirm is the branch recipient's (or, for a pickup, the business's own), never the sign-in number. */
  business?: { orgId: string; contactPhone: string | null } | null;
  /** The chosen delivery address's recipient number; null for branch pickup. */
  recipientPhone: string | null;
  onChanged: () => void;
}) {
  const { locale, t } = useI18n();
  const c = COPY[locale];
  const router = useRouter();
  const [phone, setPhone] = useState<CanonicalPhone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const otherNumber = Boolean(account?.e164 && recipientPhone && recipientPhone !== account.e164);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone) return;
    const fd = new FormData();
    fd.set("countryIso2", phone.countryIso2);
    fd.set("national", phone.national);
    fd.set("e164", phone.e164);
    start(async () => {
      setError(null);
      const r = await setPhoneAction({ ok: false }, fd);
      if (!r.ok) {
        setError(r.code ?? "profileIdentity.phone.error");
        return;
      }
      router.refresh();
      onChanged();
    });
  };

  if (business) {
    const target = recipientPhone ?? business.contactPhone;
    return (
      <section className={styles.card} aria-labelledby="co-phone">
        <h2 id="co-phone" className={styles.cardTitle} data-plain><ShieldIcon size={20} aria-hidden="true" />{c.businessTitle}</h2>
        <div className="flex flex-col gap-sm">
          {target ? (
            <>
              <p className="text-body">{c.businessVerify} <bdi dir="ltr">{maskPhone(target)}</bdi></p>
              <PhoneVerifyPanel business={{ orgId: business.orgId, e164: target }} onVerified={onChanged} />
            </>
          ) : <p className="text-body">{c.businessNone}</p>}
          {recipientPhone ? <Link href={`${base}/addresses?from=checkout`} className={LINK}>{c.addresses}</Link> : <Link href={`${base}/profile?from=checkout`} className={LINK}>{c.change}</Link>}
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card} aria-labelledby="co-phone">
      <h2 id="co-phone" className={styles.cardTitle} data-plain><ShieldIcon size={20} aria-hidden="true" />{c.title}</h2>
      <div className="flex flex-col gap-sm">
        {!account?.e164 ? (
          <form onSubmit={save} className="flex flex-col gap-sm">
            <p className="text-body">{c.add}</p>
            <PhoneField id="checkout-phone" onChange={setPhone} />
            {error ? <InlineError>{t(error)}</InlineError> : null}
            <div>
              <Button type="submit" size="sm" disabled={!phone || pending}>{pending ? c.saving : c.save}</Button>
            </div>
          </form>
        ) : !account.verified ? (
          <>
            <p className="text-body">{c.verify} <bdi dir="ltr">{maskPhone(account.e164)}</bdi></p>
            <PhoneVerifyPanel onVerified={onChanged} />
            <Link href={`${base}/profile?from=checkout`} className={LINK}>{c.change}</Link>
          </>
        ) : null}
        {otherNumber ? (
          <>
            <p className="text-label text-warning" role="status">{c.otherNumber}</p>
            <PhoneVerifyPanel extra={{ e164: recipientPhone! }} onVerified={onChanged} />
            <Link href={`${base}/addresses?from=checkout`} className={LINK}>{c.addresses}</Link>
          </>
        ) : null}
      </div>
    </section>
  );
}
