"use client";

import { useId } from "react";
import { Input, LabeledField } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { ZONES } from "@/lib/marketplace/delivery-prices";
import { cn } from "@/lib/ui/cn";
import { FieldError, NumberField, useDeliveryForm } from "./delivery-form-parts";
import { SettingsChoice, SettingsSection } from "./settings-parts";

const M = "marketplaceDelivery";

/** The two kinds of free delivery: Aladdin's own offer, and the showrooms'. */
export function DeliveryFree() {
  const { t } = useI18n();
  const { draft, errors, canManage, today, edit } = useDeliveryForm();
  const id = useId();
  const offer = draft.platform_offer;
  return (
    <>
      <p className="text-body text-fg-secondary">{t(`${M}.free.note`)}</p>
      <SettingsSection title={t(`${M}.free.platform`)} note={t(`${M}.free.platformNote`)}>
        <SettingsChoice
          legend={t(`${M}.free.platformState`)}
          options={[true, false].map((value) => ({ value, title: t(`${M}.choices.offer.${value}`) }))}
          value={offer.on}
          disabled={!canManage}
          onSelect={(on) => edit((d) => { d.platform_offer.on = on; })}
        />
        {offer.on ? (
          <>
            <div className="grid gap-md sm:grid-cols-2">
              <NumberField path="platform_offer.min_egp" label={t(`${M}.free.min`)} value={offer.min_egp} onChange={(value) => edit((d) => { d.platform_offer.min_egp = value; })} />
              <div className="flex flex-col gap-1.5">
                <LabeledField label={t(`${M}.free.lastDay`)} htmlFor={`${id}-day`}>
                  <Input
                    id={`${id}-day`}
                    type="date"
                    min={today}
                    value={offer.last_day}
                    disabled={!canManage}
                    aria-invalid={"platform_offer.last_day" in errors}
                    aria-describedby={`${id}-day-note`}
                    onChange={(e) => edit((d) => { d.platform_offer.last_day = e.target.value; })}
                  />
                </LabeledField>
                {offer.last_day !== "" && offer.last_day < today ? (
                  <p id={`${id}-day-note`} role="status" className="text-label text-warning">{t(`${M}.free.ended`)}</p>
                ) : (
                  <FieldError path="platform_offer.last_day" id={`${id}-day-note`} />
                )}
              </div>
            </div>
            <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-zones-error`}>
              <legend className="mb-1.5 text-label font-medium text-fg-secondary">{t(`${M}.free.zones`)}</legend>
              <div className="flex flex-wrap gap-sm">
                {ZONES.map((zone) => {
                  const on = offer.zones.includes(zone);
                  return (
                    <button
                      key={zone}
                      type="button"
                      aria-pressed={on}
                      disabled={!canManage}
                      onClick={() => edit((d) => { d.platform_offer.zones = ZONES.filter((z) => (z === zone ? !on : d.platform_offer.zones.includes(z))); })}
                      className={cn(
                        "min-h-11 rounded-pill border px-md text-body text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-70",
                        on ? "border-accent bg-accent-solid/15 font-medium" : "border-strong",
                      )}
                    >
                      {t(`${M}.zones.${zone}`)}
                    </button>
                  );
                })}
              </div>
              <FieldError path="platform_offer.zones" id={`${id}-zones-error`} />
            </fieldset>
          </>
        ) : null}
      </SettingsSection>
      <SettingsSection title={t(`${M}.free.sellers`)} note={t(`${M}.free.sellersNote`)}>
        <SettingsChoice
          legend={t(`${M}.free.sellersState`)}
          options={[true, false].map((value) => ({ value, title: t(`${M}.choices.seller_offers.${value}`), hint: t(`${M}.choiceHints.seller_offers.${value}`) }))}
          value={draft.seller_offers}
          disabled={!canManage}
          onSelect={(value) => edit((d) => { d.seller_offers = value; })}
        />
      </SettingsSection>
      {offer.on && draft.seller_offers ? (
        <SettingsSection title={t(`${M}.free.both`)}>
          <SettingsChoice
            legend={t(`${M}.free.bothPay`)}
            options={(["seller", "aladdin"] as const).map((value) => ({ value, title: t(`${M}.choices.both_pay.${value}`), hint: t(`${M}.choiceHints.both_pay.${value}`) }))}
            value={draft.both_pay}
            disabled={!canManage}
            onSelect={(value) => edit((d) => { d.both_pay = value; })}
          />
        </SettingsSection>
      ) : null}
    </>
  );
}
