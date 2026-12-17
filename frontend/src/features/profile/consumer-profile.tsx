"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { Card, InlineError, InlineSuccess } from "@/components/ui/primitives";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { PhoneField } from "@/components/ui/phone-field";
import { BirthdayPicker } from "@/components/ui/birthday-picker";
import { useDialogFocus } from "@/lib/ui/use-dialog-focus";
import { PencilIcon, XIcon } from "@/components/ui/icons";
import { NationalityPicker } from "@/components/ui/nationality-picker";
import type { CanonicalPhone } from "@/lib/contact/phone";
import { cn } from "@/lib/ui/cn";
import { setBirthDateAction, setGenderAction, setNamePartsAction, setNationalityAction, setPhoneAction, type IdentityFieldState } from "@/server/actions/profile-identity";
import type { MyIdentity } from "@/server/queries/profile-identity";
import { AvatarField } from "@/features/settings/avatar-field";

const NONE: IdentityFieldState = { ok: false };

/** Until first/last name are saved separately, the one display name is split at its first space. */
function splitName(displayName: string): { first: string; last: string } {
  const [first = "", ...rest] = displayName.trim().split(/\s+/);
  return { first, last: rest.join(" ") };
}

/** `+201012345678` shown as `+20-10-12345678` (country code, then the first two digits, then the rest), as Noon does. */
const formatPhone = (e164: string) => e164.replace(/^(\+\d{1,3}?)(\d{2})(\d+)$/, "$1-$2-$3");

const dmy = (iso: string) => iso.split("-").reverse().join(" / ");

/**
 * `/home/profile` for a personal (consumer) account, laid out as Noon's profile page: a title and subtitle, a "Contact information"
 * card and a "Personal information" card, then one UPDATE PROFILE button. The button saves only what changed, one field at a time
 * through that field's own single-purpose RPC (display name, phone and gender are three authorities - never one transaction), and
 * reports every field that failed. Only data the account really has is shown: the e-mail is the (masked) sign-in contact and is
 * read-only; there is no birthday or nationality on the account to show.
 */
export function ConsumerProfile({ identity, signInEmail, today }: { identity: MyIdentity; signInEmail: string | null; /** the server's date, `YYYY-MM-DD`: the device clock is never trusted for what a birthday may be */ today: string }) {
  const { t, locale } = useI18n();
  const ar = locale === "ar";
  const router = useRouter();
  const initialName = { first: identity.firstName ?? splitName(identity.displayName).first, last: identity.lastName ?? (identity.firstName ? "" : splitName(identity.displayName).last) };
  const [saved, setSaved] = useState({
    first: initialName.first,
    last: initialName.last,
    nationality: identity.nationalityIso2 ?? "",
    birthDate: identity.birthDate ?? "",
    gender: identity.gender,
  });
  const [first, setFirst] = useState(initialName.first);
  const [last, setLast] = useState(initialName.last);
  const [nationality, setNationality] = useState(identity.nationalityIso2 ?? "");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState<"female" | "male" | null>(identity.gender);
  const [failed, setFailed] = useState<string[]>([]);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();
  const [phoneOpen, setPhoneOpen] = useState(false);

  const nameChanged = first.trim().length > 0 && (first.trim() !== saved.first || last.trim() !== saved.last);
  const nationalityChanged = nationality !== saved.nationality;
  // the birthday is added once; a saved one is shown as it is and never edited
  const birthDateChanged = !saved.birthDate && birthDate !== "";
  const genderChanged = gender !== saved.gender;
  const dirty = nameChanged || genderChanged || nationalityChanged || birthDateChanged;

  const update = () => {
    setFailed([]);
    setDone(false);
    startTransition(async () => {
      const errors: string[] = [];
      const next = { ...saved };
      if (nameChanged) {
        const data = new FormData();
        data.set("firstName", first.trim());
        data.set("lastName", last.trim());
        const result = await setNamePartsAction(NONE, data);
        if (result.ok) { next.first = first.trim(); next.last = last.trim(); }
        else errors.push(result.code ? t(result.code) : ar ? "الاسم" : "Name");
      }
      if (genderChanged) {
        const data = new FormData();
        data.set("gender", gender ?? "");
        const result = await setGenderAction(NONE, data);
        if (result.ok) next.gender = gender;
        else errors.push(ar ? "النوع" : "Gender");
      }
      if (nationalityChanged) {
        const data = new FormData();
        data.set("nationality", nationality);
        const result = await setNationalityAction(NONE, data);
        if (result.ok) next.nationality = nationality;
        else errors.push(ar ? "الجنسية" : "Nationality");
      }
      if (birthDateChanged) {
        const data = new FormData();
        data.set("birthDate", birthDate);
        const result = await setBirthDateAction(NONE, data);
        if (result.ok) next.birthDate = birthDate;
        else errors.push(ar ? "تاريخ الميلاد" : "Birthday");
      }
      setSaved(next);
      setFailed(errors);
      setDone(errors.length === 0);
      router.refresh();
    });
  };

  const pencil = <PencilIcon size={16} className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-fg-muted" />;
  const field = "min-h-14 rounded-lg";
  return (
    <div className="flex min-w-0 flex-col gap-lg" data-testid="consumer-profile">
      <div className="flex min-w-0 flex-col gap-lg">
      <div className="flex flex-col gap-1">
        <h1 className="text-headline text-fg">{ar ? "الملف الشخصي" : "Profile"}</h1>
        <p className="text-body text-fg-secondary">{ar ? "اعرض وحدّث بياناتك الشخصية وبيانات التواصل" : "View & update your personal and contact information"}</p>
      </div>

      <Card className="flex flex-col gap-lg rounded-xl p-xl">
        <h2 className="text-title font-semibold text-fg">{ar ? "البيانات الشخصية" : "Personal information"}</h2>
        <div id="identity">
          <AvatarField avatarUrl={identity.avatarUrl} displayName={identity.displayName} />
        </div>
        <div className="grid items-start gap-x-lg gap-y-xl tablet:grid-cols-2 desktop:max-w-4xl" id="display-name">
          <LabeledField label={ar ? "الاسم الأول" : "First name"} htmlFor="firstName">
            <div className="relative">
              <Input id="firstName" required maxLength={40} value={first} onChange={(event) => setFirst(event.target.value)} autoComplete="given-name" className={cn(field, "pe-10")} />
              {pencil}
            </div>
          </LabeledField>
          <LabeledField label={ar ? "الاسم الأخير" : "Last name"} htmlFor="lastName">
            <div className="relative">
              <Input id="lastName" maxLength={40} value={last} onChange={(event) => setLast(event.target.value)} autoComplete="family-name" className={cn(field, "pe-10")} />
              {pencil}
            </div>
          </LabeledField>
          <LabeledField label={ar ? "تاريخ الميلاد" : "Birthday"} htmlFor="birthDate" hint={ar ? "لا يمكن تغييره لاحقاً" : "This cannot be changed later"}>
            {saved.birthDate ? (
              <Input id="birthDate" value={dmy(saved.birthDate)} readOnly dir="ltr" className={cn(field, "bg-surface-2")} />
            ) : (
              <BirthdayPicker id="birthDate" value={birthDate} onChange={setBirthDate} max={today} today={today} locale={ar ? "ar" : "en"} />
            )}
          </LabeledField>
          <div className="flex flex-col gap-sm" role="group" aria-labelledby="gender-label">
            <span id="gender-label" className="text-label font-medium text-fg-secondary">{ar ? "النوع" : "Gender"}</span>
            <div className="flex flex-wrap gap-sm">
              {([["male", ar ? "ذكر" : "Male"], ["female", ar ? "أنثى" : "Female"]] as const).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={gender === value}
                  // choosing the selected one again clears it
                  onClick={() => setGender(gender === value ? null : value)}
                  className={cn(
                    "min-h-14 min-w-28 rounded-lg border px-md py-2 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                    gender === value ? "border-accent bg-accent-solid/15 text-accent" : "bg-surface text-fg-secondary hover:bg-surface-2",
                  )}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
          <LabeledField label={ar ? "الجنسية" : "Nationality"} htmlFor="nationality">
            <NationalityPicker id="nationality" value={nationality} onChange={setNationality} locale={ar ? "ar" : "en"} placeholder={ar ? "ابحث عن الدولة" : "Search for a country"} />
          </LabeledField>
        </div>
      </Card>

      <Card className="flex flex-col gap-lg rounded-xl p-xl">
        <h2 className="text-title font-semibold text-fg">{ar ? "بيانات التواصل" : "Contact information"}</h2>
        <div className="grid items-start gap-lg tablet:grid-cols-2 desktop:max-w-4xl">
          {signInEmail ? (
            <LabeledField label={ar ? "البريد الإلكتروني" : "Email"} htmlFor="profile-email">
              <Input id="profile-email" value={signInEmail} readOnly dir="ltr" className={cn(field, "bg-surface-2")} />
            </LabeledField>
          ) : null}
          <div className="flex flex-col gap-sm" id="phone">
            <span className="text-label font-medium text-fg-secondary">{t("profileIdentity.phone.label")}</span>
            <div className="relative">
              {/* the box is dir=ltr (a number reads left to right) but the edit icon sits at the PAGE's end: on the left in Arabic, so the room for it is the box's start there */}
              <Input id="phone-national" value={identity.phoneE164 ? formatPhone(identity.phoneE164) : ""} readOnly dir="ltr" placeholder={ar ? "أضف رقم هاتفك" : "Add your phone number"} className={cn(field, ar ? "ps-10" : "pe-10")} />
              {/* a number that is also the sign-in key cannot be moved from here */}
              {identity.phoneLogin ? null : (
                <button type="button" aria-label={ar ? "تعديل رقم الهاتف" : "Change phone number"} onClick={() => setPhoneOpen(true)} className="absolute end-3 top-1/2 -translate-y-1/2 text-fg-muted hover:text-fg" data-testid="phone-edit">
                  <PencilIcon size={16} />
                </button>
              )}
            </div>
            <p className="text-label text-fg-muted">{t("profileIdentity.phone.hint")}</p>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-md">
        <Button type="button" size="md" className="min-h-12 min-w-64 rounded-lg font-semibold uppercase tracking-wide" disabled={!dirty || pending} onClick={update} data-testid="update-profile">
          {pending ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "تحديث الملف" : "Update profile"}
        </Button>
        {done ? <InlineSuccess>{ar ? "تم تحديث الملف الشخصي." : "Your profile was updated."}</InlineSuccess> : null}
        {failed.length > 0 ? <InlineError>{(ar ? "تعذّر حفظ: " : "Could not save: ") + failed.join(" · ")}</InlineError> : null}
      </div>
      </div>
      {phoneOpen ? <PhoneChangeDialog identity={identity} onClose={() => setPhoneOpen(false)} /> : null}
    </div>
  );
}

/**
 * "Change phone number", as a dialog like Noon's: the new number, then Update. It saves through the same single-purpose phone
 * action as before; the number stays unverified until a verification step exists for an account that already has one.
 */
function PhoneChangeDialog({ identity, onClose }: { identity: MyIdentity; onClose: () => void }) {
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
      const data = new FormData();
      data.set("countryIso2", phone.countryIso2);
      data.set("national", phone.national);
      data.set("e164", phone.e164);
      const result = await setPhoneAction(NONE, data);
      if (result.ok) {
        router.refresh();
        onClose();
      } else {
        setError(result.code ? t(result.code) : ar ? "تعذّر حفظ رقم الهاتف" : "Could not save the phone number");
      }
    });
  };

  return (
    <div className="fixed inset-0 z-popover flex items-center justify-center bg-brand-basalt/40 p-md" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="phone-dialog-title" className="flex w-full max-w-md flex-col gap-lg rounded-xl border bg-surface p-xl shadow-lg" data-testid="phone-dialog">
        <div className="flex items-center justify-between gap-md">
          <h2 id="phone-dialog-title" className="text-title font-semibold text-fg">{ar ? "تغيير رقم الهاتف" : "Change phone number"}</h2>
          <button type="button" onClick={onClose} aria-label={ar ? "إغلاق" : "Close"} className="grid size-9 place-items-center rounded-md text-fg-secondary hover:bg-surface-2"><XIcon size={18} /></button>
        </div>
        <p className="text-center text-body text-fg-secondary">{ar ? "أدخل رقم الهاتف الجديد" : "Please enter the new phone number"}</p>
        <div className="flex flex-col gap-sm">
          <span className="text-label font-semibold text-fg">{ar ? "رقم الهاتف الجديد" : "New phone number"}</span>
          <PhoneField id="new-phone" defaultCountryIso2={identity.phoneCountryIso2} onChange={setPhone} />
        </div>
        {error ? <InlineError>{error}</InlineError> : null}
        <Button type="button" size="md" className="min-h-12 w-full rounded-lg font-semibold uppercase tracking-wide" disabled={!phone || pending} onClick={submit} data-testid="phone-dialog-update">
          {pending ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "تحديث" : "Update"}
        </Button>
      </div>
    </div>
  );
}
