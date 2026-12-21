"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/controls";
import { CheckIcon, HomeIcon, PlusIcon } from "@/components/ui/icons";
import { cn } from "@/lib/ui/cn";
import { Badge, Card, InlineError } from "@/components/ui/primitives";
import type { MapsConfig } from "@/lib/env/maps";
import { useI18n } from "@/lib/i18n/context";
import { deleteBuyerAddressAction, setDefaultBuyerAddressAction } from "@/server/actions/marketplace-addresses";
import { AddressForm } from "./address-form";
import { ADDRESS_KINDS, MAX_ADDRESSES, maskPhone, phoneState, placeLabel, streetLine, type SavedAddress } from "./address-model";
import { PhoneVerifyPanel } from "./phone-verify-panel";

/**
 * The buyer's saved addresses: list, add, edit, delete, default, and the mobile verification state of each. The page above it
 * loads the data; every change is a server action and the page then refreshes, so what is shown is always what the database holds.
 * No value of an address is placed in a URL or logged.
 */
export function AddressesView({ addresses, accountPhone, mapsConfig, suggestion = null }: { addresses: SavedAddress[]; accountPhone: string | null; mapsConfig: MapsConfig; /** the location given at onboarding, offered as the start of a first address */ suggestion?: { governorate_key: string; area_key: string; label: string } | null }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [editing, setEditing] = useState<SavedAddress | { fresh: true; seeded: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // one address per kind (Home, Work, Other): a kind already saved is not offered again
  const freeKinds = ADDRESS_KINDS.filter((k) => !addresses.some((a) => a.kind === k));
  const [error, setError] = useState<string | null>(null);

  async function run(action: Promise<{ ok: boolean; code?: string }>) {
    setError(null);
    const r = await action;
    if (!r.ok) setError(t(r.code ?? "buyerAddresses.error.failed", { max: MAX_ADDRESSES }));
    else router.refresh();
    setConfirmDelete(null);
  }

  if (editing) {
    return (
      <Card>
        <AddressForm
          initial={"fresh" in editing ? null : editing}
          seed={"fresh" in editing && editing.seeded ? suggestion : null}
          availableKinds={freeKinds}
          accountPhone={accountPhone}
          mapsConfig={mapsConfig}
          isFirst={addresses.length === 0}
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
    <div className="rounded-xl border bg-surface p-lg" data-testid="addresses-view">
      {/* Noon's tabs: Address (a Locker / Pickup point tab is not offered - this product has no pickup points) */}
      <div role="tablist" className="mb-lg border-b">
        <span role="tab" aria-selected="true" className="inline-block border-b-2 border-accent px-md py-2.5 text-body font-semibold text-accent">{locale === "ar" ? "العناوين" : "Address"}</span>
      </div>
      {error ? <div className="mb-md"><InlineError>{error}</InlineError></div> : null}
      <div className="grid gap-md tablet:grid-cols-2">
        <button
          type="button"
          onClick={() => setEditing({ fresh: true, seeded: false })}
          disabled={freeKinds.length === 0}
          className="flex min-h-44 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-strong text-body font-semibold text-accent transition-colors hover:bg-surface-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-50"
        >
          <PlusIcon size={20} />
          {t("buyerAddresses.list.add")}
        </button>
        {suggestion && addresses.length === 0 ? (
          <button
            type="button"
            onClick={() => setEditing({ fresh: true, seeded: true })}
            className="flex min-h-44 flex-col items-start justify-between gap-2 rounded-xl border border-strong bg-surface p-md text-start transition-colors hover:bg-surface-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            data-testid="address-suggestion"
          >
            <span className="grid size-10 place-items-center rounded-md bg-surface-2 text-fg-secondary"><HomeIcon size={20} /></span>
            <span className="flex flex-col gap-1">
              <span className="text-body-lg font-semibold text-fg">{suggestion.label}</span>
              <span className="text-label text-fg-muted">{locale === "ar" ? "الموقع الذي سجّلته عند التسجيل" : "The location you gave when you signed up"}</span>
            </span>
            <span className="text-body font-semibold text-accent">{locale === "ar" ? "أكمل هذا العنوان" : "Complete this address"}</span>
          </button>
        ) : null}
        {addresses.map((a) => {
          const state = phoneState(a, accountPhone);
          return (
            <article key={a.id} className={cn("flex min-w-0 flex-col overflow-hidden rounded-xl border", a.is_default ? "border-accent" : "border-strong")} data-testid="address-card">
              <div className="flex flex-1 gap-3 p-md">
                <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-2 text-fg-secondary"><HomeIcon size={20} /></span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-xs">
                    <span className="text-body-lg font-semibold text-fg">{a.nickname ?? t(`buyerAddresses.kind.${a.kind}`)}</span>
                    {a.nickname ? <Badge>{t(`buyerAddresses.kind.${a.kind}`)}</Badge> : null}
                    {a.is_default ? <Badge>{t("buyerAddresses.list.defaultBadge")}</Badge> : null}
                  </div>
                  <p className="text-label text-fg-secondary">{placeLabel(a, locale)}</p>
                  <p className="text-label text-fg-secondary">{streetLine(a, { building: t("buyerAddresses.list.buildingLabel"), floor: t("buyerAddresses.list.floorLabel"), apartment: t("buyerAddresses.list.apartmentLabel") })}</p>
                  <p className="text-label text-fg">
                    {`${a.recipient_first_name} ${a.recipient_last_name}`} · <bdi dir="ltr">{maskPhone(a.recipient_phone_e164)}</bdi>
                    {state === "ready" ? <span className="ms-1 inline-flex items-center gap-1 text-success" data-testid="phone-state-ready"><CheckIcon size={14} />{t("buyerAddresses.phone.verified")}</span> : null}
                  </p>
                  {state === "verify" ? (
                    <div className="flex flex-col gap-xs" data-testid="phone-state-verify">
                      <p className="text-label text-warning">{t("buyerAddresses.phone.needsVerification")}</p>
                      <PhoneVerifyPanel />
                    </div>
                  ) : null}
                  {state === "own_number_only" ? (
                    <div className="flex flex-col gap-xs" data-testid="phone-state-own">
                      <p className="text-label text-warning">{t("buyerAddresses.phone.needsVerification")}</p>
                      <PhoneVerifyPanel extra={{ e164: a.recipient_phone_e164 }} />
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-xs bg-surface-2 px-md py-1.5">
                <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>{t("buyerAddresses.list.edit")}</Button>
                {a.is_default ? null : <Button variant="ghost" size="sm" onClick={() => run(setDefaultBuyerAddressAction(a.id))}>{t("buyerAddresses.list.setDefault")}</Button>}
                {confirmDelete === a.id ? (
                  <>
                    <span className="self-center text-label text-fg-secondary">{t("buyerAddresses.list.deleteConfirm")}</span>
                    <Button variant="danger" size="sm" onClick={() => run(deleteBuyerAddressAction(a.id))}>{t("buyerAddresses.list.deleteYes")}</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(null)}>{t("buyerAddresses.list.deleteNo")}</Button>
                  </>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(a.id)}>{t("buyerAddresses.list.delete")}</Button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
