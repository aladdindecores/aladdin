"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/controls";
import { showToast } from "@/components/ui/toast";
import { useI18n } from "@/lib/i18n/context";
import { ZONES, changedPaths, readDraft, toDraft, type DeliveryDraft, type DeliveryPrices } from "@/lib/marketplace/delivery-prices";
import { saveDeliveryPricesAction } from "@/server/actions/marketplace-delivery-prices";
import { DeliveryFormProvider, NamedRow, NumberField, PriceFields, useDeliveryForm } from "./delivery-form-parts";
import { DeliveryFree } from "./delivery-free";
import { DeliveryPlaces } from "./delivery-places";
import { DeliverySizes } from "./delivery-sizes";
import type { TypeName } from "./delivery-text";
import { DeliveryTry } from "./delivery-try";
import { SettingsChoice, SettingsSave, SettingsSection } from "./settings-parts";

const M = "marketplaceDelivery";
const TABS = ["prices", "places", "sizes", "free"] as const;
type Tab = (typeof TABS)[number];
/** The tab a field is on. */
const tabOf = (path: string): Tab =>
  /^(places|governorates)/.test(path) ? "places" : path.startsWith("types") ? "sizes" : /^(platform_offer|seller_offers|both_pay)/.test(path) ? "free" : "prices";

/**
 * The delivery price list (ADR-0046). One document in four tabs, saved whole as the next version; key this form on
 * `version` so a successful save starts again from what is stored.
 */
export function DeliveryPricesForm({ prices: stored, version, types, canManage, today }: { prices: DeliveryPrices; version: number; types: TypeName[]; canManage: boolean; today: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  const [draft, setDraft] = useState<DeliveryDraft>(() => toDraft(stored));
  const [tab, setTab] = useState<Tab>("prices");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { prices, errors } = useMemo(() => readDraft(draft, stored), [draft, stored]);
  const ready = prices !== null && changedPaths(stored, prices).length > 0;
  const wrongTabs = TABS.filter((name) => Object.keys(errors).some((path) => tabOf(path) === name));

  const edit = (change: (d: DeliveryDraft) => void) =>
    setDraft((now) => {
      const next = structuredClone(now);
      change(next);
      return next;
    });
  const save = () => {
    if (!prices) return;
    setError(null);
    start(async () => {
      const result = await saveDeliveryPricesAction(prices, version, reason.trim()).catch(() => ({ ok: false, code: `${M}.errors.unavailable` }));
      if (!result.ok) return setError(result.code);
      showToast(t(result.code));
      router.refresh();
    });
  };

  return (
    <DeliveryFormProvider value={{ draft, prices, errors, types, canManage, today, edit }}>
      <form
        className="flex flex-col gap-lg"
        data-testid="delivery-prices-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && reason.trim().length >= 3 && !pending) save();
        }}
      >
        <div role="tablist" aria-label={t(`${M}.title`)} className="flex flex-wrap gap-sm">
          {TABS.map((name, index) => (
            <Button
              key={name}
              role="tab"
              id={`${id}-tab-${name}`}
              aria-controls={`${id}-panel`}
              aria-selected={tab === name}
              tabIndex={tab === name ? 0 : -1}
              variant={tab === name ? "primary" : "outline"}
              onClick={() => setTab(name)}
              onKeyDown={(e) => {
                const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
                if (!step) return;
                e.preventDefault();
                const forward = getComputedStyle(e.currentTarget).direction === "rtl" ? -step : step;
                const next = TABS[(index + forward + TABS.length) % TABS.length]!;
                setTab(next);
                document.getElementById(`${id}-tab-${next}`)?.focus();
              }}
            >
              {t(`${M}.tabs.${name}`)}
            </Button>
          ))}
        </div>
        <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`} className="flex flex-col gap-lg">
          {tab === "prices" ? <Prices /> : tab === "places" ? <DeliveryPlaces /> : tab === "sizes" ? <DeliverySizes /> : <DeliveryFree />}
          {tab === "free" ? null : <DeliveryTry />}
        </div>
        {canManage ? (
          <SettingsSave
            reason={reason}
            onReason={setReason}
            hint={t(`${M}.reasonHint`)}
            error={error ? t(error) : null}
            extra={
              error === `${M}.errors.stale` ? (
                <Button variant="outline" size="sm" className="self-start" onClick={() => router.refresh()}>{t(`${M}.reload`)}</Button>
              ) : wrongTabs.length ? (
                <p role="status" className="text-label text-danger">{t(`${M}.fixFirst`, { tabs: wrongTabs.map((name) => t(`${M}.tabs.${name}`)).join(" - ") })}</p>
              ) : null
            }
            pending={pending}
            ready={ready}
            label={t(`${M}.save`)}
          />
        ) : null}
      </form>
    </DeliveryFormProvider>
  );
}

function Prices() {
  const { t } = useI18n();
  const { draft, canManage, edit } = useDeliveryForm();
  return (
    <>
      <SettingsSection title={t(`${M}.prices.normal`)} note={t(`${M}.prices.normalNote`)}>
        {ZONES.map((zone) => {
          const row = draft.zones[zone];
          return (
            <NamedRow
              key={zone}
              name={t(`${M}.zones.${zone}`)}
              action={
                canManage ? (
                  <button type="button" className="min-h-11 text-label text-fg-secondary underline underline-offset-4 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus" onClick={() => edit((d) => { d.zones[zone].on = !row.on; })}>
                    {t(`${M}.prices.${row.on ? "turnOff" : "turnOn"}`)}
                  </button>
                ) : null
              }
            >
              {row.on ? <PriceFields path={`zones.${zone}`} row={row} speed={0} days onEdit={(change) => edit((d) => change(d.zones[zone]))} /> : <p className="text-body text-fg-secondary">{t(`${M}.prices.off`)}</p>}
            </NamedRow>
          );
        })}
      </SettingsSection>
      <SettingsSection title={t(`${M}.prices.fast`)} note={t(`${M}.prices.fastNote`)}>
        <SettingsChoice
          legend={t(`${M}.prices.fastOffered`)}
          options={[true, false].map((value) => ({ value, title: t(`${M}.choices.fast_enabled.${value}`) }))}
          value={draft.fast_enabled}
          disabled={!canManage}
          onSelect={(value) => edit((d) => { d.fast_enabled = value; })}
        />
        {draft.fast_enabled ? (
          <>
            {ZONES.filter((zone) => draft.zones[zone].on).map((zone) => (
              <NamedRow key={zone} name={t(`${M}.zones.${zone}`)}>
                <PriceFields path={`zones.${zone}`} row={draft.zones[zone]} speed={1} onEdit={(change) => edit((d) => change(d.zones[zone]))} />
              </NamedRow>
            ))}
            <SettingsChoice
              legend={t(`${M}.prices.fastBy`)}
              options={(["aladdin", "all"] as const).map((value) => ({ value, title: t(`${M}.choices.fast_by.${value}`), hint: t(`${M}.choiceHints.fast_by.${value}`) }))}
              value={draft.fast_by}
              disabled={!canManage}
              onSelect={(value) => edit((d) => { d.fast_by = value; })}
            />
          </>
        ) : null}
      </SettingsSection>
      <SettingsSection title={t(`${M}.prices.limits`)} note={t(`${M}.prices.limitsNote`)}>
        <div className="grid gap-md sm:grid-cols-2">
          {(["allow", "approve"] as const).map((name) => (
            <NumberField key={name} path={`${name}_percent`} label={`${t(`${M}.prices.${name}`)} (${t("marketplacePayments.units.percent")})`} value={draft[`${name}_percent`]} onChange={(value) => edit((d) => { d[`${name}_percent`] = value; })} />
          ))}
        </div>
      </SettingsSection>
    </>
  );
}
