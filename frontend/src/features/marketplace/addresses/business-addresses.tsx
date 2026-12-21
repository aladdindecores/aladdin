"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { BadgeCheckIcon, HomeIcon, PencilIcon, PlusIcon } from "@/components/ui/icons";
import { Badge, Card } from "@/components/ui/primitives";
import { branchState, TONE, type BranchGovernanceRow } from "@/features/organization/branch-governance";
import type { MapsConfig } from "@/lib/env/maps";
import { resolveBilingualText } from "@/lib/i18n/bilingual";
import { useI18n } from "@/lib/i18n/context";
import { requestBranchVerificationAction, setBranchActiveAction } from "@/server/actions/organization-governance";
import { createBranchWithAddressAction, saveBranchWithAddressAction } from "@/server/actions/business-addresses";
import { AddressForm } from "./address-form";
import { PhoneVerifyPanel } from "./phone-verify-panel";
import { placeLabel, streetLine, type SavedAddress } from "./address-model";

export type BusinessAddressItem = SavedAddress & { branchId: string };
/** One branch card: what the owner sees of a branch, and whether this person may change it. */
export type BranchCardRow = Pick<BranchGovernanceRow, "id" | "name" | "nameAr" | "nameEn" | "isActive" | "locationVerified" | "reviewStatus" | "reviewReason" | "hasUnreviewedChanges"> & { canManage: boolean };
/** The place given when the account was created, offered as the start of a branch's address. */
export type BranchSuggestion = { governorate_key: string; area_key: string; label: string };

type Editing = { kind: "branch"; row: BranchCardRow; address: BusinessAddressItem | null; seeded: boolean } | { kind: "newBranch" };

/**
 * The branches of a business, one card each, in the same design as a person's own address cards. A branch (the main branch
 * included) holds exactly one address and has no receiving person. The pencil opens the branch's names and its address in one form;
 * "request verification" and "deactivate" sit beside it. The database re-checks who may do what; `canManage` only decides which
 * buttons are offered.
 */
export function BusinessAddresses({ orgId, rows, addresses, mapsConfig, orgIsApproved, canAddBranch = false, suggestions = {}, defaultRecipientPhone }: {
  orgId: string;
  rows: BranchCardRow[];
  addresses: BusinessAddressItem[];
  mapsConfig: MapsConfig;
  orgIsApproved: boolean;
  /** Offers "Add branch": the branch and its address are created together. */
  canAddBranch?: boolean;
  /** Per branch id: the registration location of a branch that has no address yet. */
  suggestions?: Record<string, BranchSuggestion>;
  /** Asks who receives orders at each branch, starting the number from this one (the account's own, or null). Left out: no recipient section. */
  defaultRecipientPhone?: string | null;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const ar = locale === "ar";
  const [editing, setEditing] = useState<Editing | null>(null);
  const [nameAr, setNameAr] = useState("");
  const [nameEn, setNameEn] = useState("");

  function open(next: Editing) {
    if (next.kind === "branch") {
      setNameAr(next.row.nameAr ?? "");
      setNameEn(next.row.nameEn ?? "");
    } else {
      setNameAr("");
      setNameEn("");
    }
    setEditing(next);
  }

  if (editing) {
    const isNew = editing.kind === "newBranch";
    const row = editing.kind === "branch" ? editing.row : null;
    return (
      <Card>
        <AddressForm
          initial={isNew ? null : editing.address}
          seed={!isNew && editing.seeded ? suggestions[editing.row.id] : null}
          availableKinds={["home"]}
          accountPhone={null}
          defaultRecipientPhone={defaultRecipientPhone}
          mapsConfig={mapsConfig}
          isFirst={false}
          title={isNew ? t("governance.branches.addTitle") : undefined}
          extraFields={
            <div className="grid gap-sm sm:grid-cols-2">
              <LabeledField label={t("settings.field.nameAr")} htmlFor="nb-name-ar">
                <Input id="nb-name-ar" value={nameAr} onChange={(e) => setNameAr(e.target.value)} dir="rtl" maxLength={120} />
              </LabeledField>
              <LabeledField label={t("settings.field.nameEn")} htmlFor="nb-name-en">
                <Input id="nb-name-en" value={nameEn} onChange={(e) => setNameEn(e.target.value)} dir="ltr" maxLength={120} />
              </LabeledField>
            </div>
          }
          save={(draft) => (row ? saveBranchWithAddressAction(orgId, row.id, { nameAr, nameEn }, draft) : createBranchWithAddressAction(orgId, { nameAr, nameEn }, draft))}
          onCancel={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-md" data-testid="business-addresses">
      {canAddBranch ? (
        <div className="flex justify-end">
          <Button variant="primary" size="sm" onClick={() => open({ kind: "newBranch" })}><PlusIcon size={15} />{t("governance.branches.add")}</Button>
        </div>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(18rem,1fr))] gap-md">
        {rows.map((b) => {
          const address = addresses.find((a) => a.branchId === b.id) ?? null;
          const suggestion = suggestions[b.id];
          const state = branchState(b);
          const displayName = resolveBilingualText(locale, b.name, b.nameAr, b.nameEn);
          const canRequest = orgIsApproved && b.isActive && state !== "pending_review" && (!b.locationVerified || b.hasUnreviewedChanges);
          return (
            <article key={b.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-strong" data-testid="branch-address-card" data-branch={b.id}>
              <div className="flex flex-1 gap-3 p-md">
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-fg-secondary"><HomeIcon size={20} /></span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-xs">
                    <span className="text-body-lg font-semibold text-fg">{displayName}</span>
                    {!b.isActive ? <Badge tone="neutral">{t("governance.branches.inactive")}</Badge> : null}
                    <Badge tone={TONE[state]}>
                      {state === "verified" ? <BadgeCheckIcon size={13} /> : null}
                      {t(`governance.branches.status.${state}`)}
                    </Badge>
                  </div>
                  {address ? (
                    <>
                      <p className="text-label text-fg-secondary">{placeLabel(address, locale)}</p>
                      <p className="text-label text-fg-secondary">{streetLine(address, { building: t("buyerAddresses.list.buildingLabel"), floor: t("buyerAddresses.list.floorLabel"), apartment: t("buyerAddresses.list.apartmentLabel") })}</p>
                      {address.recipient_phone_e164 ? (
                        <div className="flex flex-col gap-xs" data-testid="branch-recipient">
                          <p className="text-label text-fg-secondary">
                            {t("buyerAddresses.form.recipientTitle")}: {address.recipient_first_name} {address.recipient_last_name} · <span dir="ltr">{address.recipient_phone_e164}</span>
                          </p>
                          <p className={address.recipient_phone_verified ? "text-label text-success" : "text-label text-fg-muted"}>
                            {t(address.recipient_phone_verified ? "buyerAddresses.phone.confirmed" : "buyerAddresses.phone.notConfirmed")}
                          </p>
                          {b.canManage && !address.recipient_phone_verified ? <PhoneVerifyPanel business={{ orgId, e164: address.recipient_phone_e164 }} /> : null}
                        </div>
                      ) : null}
                    </>
                  ) : suggestion && b.canManage ? (
                    <>
                      <p className="text-label text-fg-secondary">{suggestion.label}</p>
                      <button type="button" className="self-start text-body font-semibold text-accent hover:underline" data-testid="branch-address-suggestion" onClick={() => open({ kind: "branch", row: b, address: null, seeded: true })}>
                        {ar ? "أكمل هذا العنوان" : "Complete this address"}
                      </button>
                    </>
                  ) : (
                    <p className="text-label text-fg-muted">{ar ? "لا يوجد عنوان لهذا الفرع بعد" : "This branch has no address yet"}</p>
                  )}
                  {b.hasUnreviewedChanges && state !== "pending_review" ? <p className="text-label text-warning" data-testid="branch-unreviewed">{t("governance.branches.unreviewed")}</p> : null}
                  {b.reviewReason && (state === "needs_changes" || state === "rejected") ? <p className="text-label text-fg-secondary" data-testid="branch-review-reason">{t("governance.branches.note")}: {b.reviewReason}</p> : null}
                </div>
              {b.canManage ? (
                <Button variant="ghost" size="sm" className="shrink-0 self-start" aria-label={t("buyerAddresses.list.edit")} title={t("buyerAddresses.list.edit")} onClick={() => open({ kind: "branch", row: b, address, seeded: false })}>
                  <PencilIcon size={15} />
                </Button>
              ) : null}
              </div>
              {b.canManage ? (
                <div className="flex items-stretch bg-surface-2 [&>*+*]:border-s">
                  {canRequest ? (
                    <div className="flex flex-1 items-center justify-center py-1.5">
                    <ConfirmDialog
                      trigger={b.locationVerified ? t("governance.branches.requestAmendment") : t("governance.branches.requestVerification")}
                      triggerVariant="ghost"
                      title={t("governance.branches.verifyTitle")}
                      body={t("governance.branches.verifyBody")}
                      confirmLabel={t("governance.branches.verifyConfirm")}
                      confirmVariant="accent"
                      formAction={requestBranchVerificationAction}
                    >
                      <input type="hidden" name="branchId" value={b.id} />
                    </ConfirmDialog>
                    </div>
                  ) : null}
                  <div className="flex flex-1 items-center justify-center py-1.5">
                  <ConfirmDialog
                    trigger={b.isActive ? t("governance.branches.deactivate") : t("governance.branches.reactivate")}
                    triggerVariant="ghost"
                    title={b.isActive ? t("governance.branches.deactivateTitle") : t("governance.branches.reactivate")}
                    body={b.isActive ? t("governance.branches.deactivateBody") : undefined}
                    confirmLabel={b.isActive ? t("governance.branches.deactivate") : t("governance.branches.reactivate")}
                    confirmVariant="primary"
                    formAction={setBranchActiveAction}
                  >
                    <input type="hidden" name="branchId" value={b.id} />
                    <input type="hidden" name="active" value={b.isActive ? "false" : "true"} />
                  </ConfirmDialog>
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
