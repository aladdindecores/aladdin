"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { Card, InlineError, InlineSuccess } from "@/components/ui/primitives";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { PhoneField } from "@/components/ui/phone-field";
import { PencilIcon, XIcon } from "@/components/ui/icons";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { splitE164, type CanonicalPhone } from "@/lib/contact/phone";
import { cn } from "@/lib/ui/cn";
import { saveBusinessEmailAction, saveBusinessNameAction, saveBusinessPhoneAction } from "@/server/actions/business-profile";
import { OrganizationImageField } from "@/features/organization/organization-image-field";
import { PhoneVerifyPanel } from "@/features/marketplace/addresses/phone-verify-panel";
import type { BusinessAccount } from "@/server/queries/business-account";

const formatPhone = (e164: string) => e164.replace(/^(\+\d{1,3}?)(\d{2})(\d+)$/, "$1-$2-$3");
const field = "min-h-14 rounded-lg";

/**
 * `/<type>/profile` for a business account: the personal profile page's layout, showing the one business record. Names and
 * e-mail are saved by the Update button (only what changed); the number through its dialog, the logo on upload. A verified
 * business renames through the review request in Settings.
 */
export function BusinessProfile({ account, settingsHref }: { account: BusinessAccount; settingsHref: string }) {
  const { t, locale } = useI18n();
  const ar = locale === "ar";
  const router = useRouter();
  const [saved, setSaved] = useState({ ar: account.nameAr ?? "", en: account.nameEn ?? "", email: account.email ?? "" });
  const [nameAr, setNameAr] = useState(saved.ar);
  const [nameEn, setNameEn] = useState(saved.en);
  const [email, setEmail] = useState(saved.email);
  const [failed, setFailed] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const nameChanged = !account.nameLocked && (nameAr.trim() !== saved.ar || nameEn.trim() !== saved.en);
  const emailChanged = email.trim() !== saved.email;

  const update = () => {
    setFailed([]);
    setDone(false);
    startTransition(async () => {
      const errors: string[] = [];
      const next = { ...saved };
      if (nameChanged) {
        const result = await saveBusinessNameAction({ ar: nameAr.trim(), en: nameEn.trim() });
        if (result.ok) { next.ar = nameAr.trim(); next.en = nameEn.trim(); }
        else errors.push(t(("code" in result && result.code) || "states.genericRetry"));
      }
      if (emailChanged) {
        const result = await saveBusinessEmailAction(email.trim());
        if (result.ok) next.email = email.trim();
        else errors.push(t(("code" in result && result.code) || "states.genericRetry"));
      }
      setSaved(next);
      setFailed(errors);
      setDone(errors.length === 0);
      router.refresh();
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-lg" data-testid="business-profile">
      <div className="flex flex-col gap-1">
        <h1 className="text-headline text-fg">{ar ? "الملف الشخصي" : "Profile"}</h1>
        <p className="text-body text-fg-secondary">{ar ? "اعرض وحدّث بيانات نشاطك وبيانات التواصل" : "View & update your business and contact information"}</p>
      </div>

      <Card className="flex flex-col gap-lg rounded-xl p-xl">
        <h2 className="text-title font-semibold text-fg">{ar ? "بيانات النشاط" : "Business information"}</h2>
        <OrganizationImageField layout="avatar" orgId={account.orgId} imageUrl={account.logoUrl} canManage />
        <div className="grid items-start gap-x-lg gap-y-xl tablet:grid-cols-2 desktop:max-w-4xl">
          <LabeledField label={ar ? "اسم النشاط بالعربي" : "Business name (Arabic)"} htmlFor="business-name-ar">
            <Input id="business-name-ar" dir="rtl" lang="ar" maxLength={120} value={nameAr} readOnly={account.nameLocked} onChange={(e) => setNameAr(e.target.value)} className={cn(field, account.nameLocked && "bg-surface-2")} />
          </LabeledField>
          <LabeledField label={ar ? "اسم النشاط بالإنجليزي" : "Business name (English)"} htmlFor="business-name-en">
            <Input id="business-name-en" dir="ltr" lang="en" maxLength={120} value={nameEn} readOnly={account.nameLocked} onChange={(e) => setNameEn(e.target.value)} className={cn(field, account.nameLocked && "bg-surface-2")} />
          </LabeledField>
        </div>
        {account.nameLocked ? (
          <p className="text-label text-fg-muted">
            {ar ? "نشاط متوثّق: تغيير الاسم بطلب مراجعة. " : "Your business is verified, so a new name is reviewed first. "}
            <Link href={settingsHref} className="font-medium text-accent hover:underline">{ar ? "اطلب مراجعة من الإعدادات" : "Request a review in Settings"}</Link>
          </p>
        ) : null}
      </Card>

      <Card className="flex flex-col gap-lg rounded-xl p-xl">
        <h2 className="text-title font-semibold text-fg">{ar ? "بيانات التواصل" : "Contact information"}</h2>
        <div className="grid items-start gap-lg tablet:grid-cols-2 desktop:max-w-4xl">
          <LabeledField label={ar ? "البريد الإلكتروني" : "Email"} htmlFor="business-email" hint={ar ? "بريد تواصل النشاط. تغييره لا يغيّر بريد الدخول." : "The business contact e-mail. Changing it does not change how you sign in."}>
            <Input id="business-email" type="email" dir="ltr" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
          </LabeledField>
          <div className="flex flex-col gap-sm">
            <span className="text-label font-medium text-fg-secondary">{ar ? "رقم الموبايل" : "Mobile number"}</span>
            <div className="relative">
              <Input aria-label={ar ? "رقم الموبايل" : "Mobile number"} value={account.contactPhone ? formatPhone(account.contactPhone) : ""} readOnly dir="ltr" className={cn(field, ar ? "ps-10" : "pe-10")} />
              <button type="button" aria-label={ar ? "تعديل رقم الهاتف" : "Change phone number"} onClick={() => setPhoneOpen(true)} className="absolute end-3 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg" data-testid="phone-edit">
                <PencilIcon size={16} />
              </button>
            </div>
            {account.contactPhone ? (
              <p className={cn("text-label", account.phoneVerified ? "text-success" : "text-fg-muted")}>
                {account.phoneVerified ? (ar ? "مؤكد" : "Confirmed") : ar ? "غير مؤكد" : "Not confirmed"}
              </p>
            ) : null}
            {account.contactPhone && !account.phoneVerified ? (
              <PhoneVerifyPanel business={{ orgId: account.orgId, e164: account.contactPhone }} />
            ) : null}
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-md">
        <Button type="button" size="md" className="min-h-12 min-w-64 rounded-lg font-semibold uppercase tracking-wide" disabled={(!nameChanged && !emailChanged) || pending} onClick={update} data-testid="update-profile">
          {pending ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "تحديث الملف" : "Update profile"}
        </Button>
        {done ? <InlineSuccess>{ar ? "تم تحديث الملف الشخصي." : "Your profile was updated."}</InlineSuccess> : null}
        {failed.length > 0 ? <InlineError>{failed.join(" · ")}</InlineError> : null}
      </div>
      {phoneOpen ? <BusinessPhoneDialog current={account.contactPhone} onClose={() => setPhoneOpen(false)} /> : null}
    </div>
  );
}

function BusinessPhoneDialog({ current, onClose }: { current: string | null; onClose: () => void }) {
  const { t, locale } = useI18n();
  const ar = locale === "ar";
  const router = useRouter();
  const dialogRef = useDialogFocus(onClose);
  const [phone, setPhone] = useState<CanonicalPhone | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    if (!phone) return;
    setError(null);
    startTransition(async () => {
      const result = await saveBusinessPhoneAction(phone.e164);
      if (result.ok) {
        router.refresh();
        onClose();
      } else setError(t(result.code ?? "states.genericRetry"));
    });
  };

  return (
    <div className="fixed inset-0 z-popover flex items-center justify-center bg-brand-basalt/40 p-md" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="business-phone-title" className="flex w-full max-w-md flex-col gap-lg rounded-xl border bg-surface p-xl shadow-lg">
        <div className="flex items-center justify-between gap-md">
          <h2 id="business-phone-title" className="text-title font-semibold text-fg">{ar ? "تغيير رقم الهاتف" : "Change phone number"}</h2>
          <button type="button" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"} className="grid size-9 place-items-center rounded-md text-fg-secondary hover:bg-surface-2"><XIcon size={18} /></button>
        </div>
        <div className="flex flex-col gap-sm">
          <span className="text-label font-semibold text-fg">{ar ? "رقم الموبايل الجديد" : "New mobile number"}</span>
          <PhoneField id="business-new-phone" defaultCountryIso2={splitE164(current)?.countryIso2} onChange={setPhone} />
        </div>
        {error ? <InlineError>{error}</InlineError> : null}
        <Button type="button" size="md" className="min-h-12 w-full rounded-lg font-semibold uppercase tracking-wide" disabled={!phone || pending} onClick={submit}>
          {pending ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "تحديث" : "Update"}
        </Button>
      </div>
    </div>
  );
}
