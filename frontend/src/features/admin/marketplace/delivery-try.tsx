"use client";

import { useId, useState } from "react";
import { Input, LabeledField, Select } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { priceFor } from "@/lib/marketplace/delivery-prices";
import { parseSettingNumber } from "@/lib/marketplace/payment-settings";
import { formatMoney } from "@/lib/ui/format";
import { useDeliveryForm } from "./delivery-form-parts";
import { placeName } from "./delivery-text";
import { SettingsSection } from "./settings-parts";

const M = "marketplaceDelivery";

/** What a buyer would pay with the numbers on the screen, and why. */
export function DeliveryTry() {
  const { t, locale } = useI18n();
  const { prices, types } = useDeliveryForm();
  const id = useId();
  const [governorate, setGovernorate] = useState("cairo");
  const [city, setCity] = useState("");
  const [type, setType] = useState(types.some((x) => x.key === "wall_panel") ? "wall_panel" : (types[0]?.key ?? ""));
  const [typedQty, setQty] = useState("12");
  const qty = parseSettingNumber(typedQty, 0);
  const price = prices && qty ? priceFor(prices, governorate, city || null, type, qty) : null;

  return (
    <SettingsSection title={t(`${M}.try.title`)} note={t(`${M}.try.note`)}>
      <div className="grid gap-md sm:grid-cols-2 lg:grid-cols-4">
        <LabeledField label={t(`${M}.places.governorate`)} htmlFor={`${id}-gov`}>
          <Select id={`${id}-gov`} value={governorate} onChange={(e) => { setGovernorate(e.target.value); setCity(""); }}>
            {GOVERNORATE_OPTIONS.map((g) => <option key={g.value} value={g.value}>{g[locale]}</option>)}
          </Select>
        </LabeledField>
        <LabeledField label={t(`${M}.places.city`)} htmlFor={`${id}-city`}>
          <Select id={`${id}-city`} value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">{t(`${M}.try.wholeGovernorate`)}</option>
            {(CITIES_BY_GOVERNORATE[governorate] ?? []).map((c) => <option key={c.value} value={c.value}>{c[locale]}</option>)}
          </Select>
        </LabeledField>
        <LabeledField label={t(`${M}.try.type`)} htmlFor={`${id}-type`}>
          <Select id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value)}>
            {types.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}
          </Select>
        </LabeledField>
        <LabeledField label={t(`${M}.try.qty`)} htmlFor={`${id}-qty`}>
          <Input id={`${id}-qty`} inputMode="numeric" autoComplete="off" maxLength={4} value={typedQty} onChange={(e) => setQty(e.target.value)} />
        </LabeledField>
      </div>
      <div aria-live="polite" className="border-t pt-md" data-testid="delivery-try">
        {!prices || !qty ? (
          <p className="text-body text-fg-secondary">{t(`${M}.try.invalid`)}</p>
        ) : !price ? (
          <p className="text-body text-fg">{t(`${M}.try.off`, { place: placeName(city ? `${governorate}/${city}` : governorate, locale) })}</p>
        ) : (
          <dl className="grid gap-md sm:grid-cols-3">
            <Outcome name={t(`${M}.speeds.normal`)} value={formatMoney(price.normal, locale)} note={t(`${M}.try.days`, { from: price.days[0], to: price.days[1] })} />
            <Outcome name={t(`${M}.speeds.fast`)} value={price.fast === null ? t(`${M}.try.fastOff`) : formatMoney(price.fast, locale)} note={price.fast === null ? "" : t(`${M}.try.nextDay`)} />
            <div>
              <dt className="text-label text-fg-muted">{t(`${M}.try.why`)}</dt>
              <dd className="text-body text-fg">
                {t(`${M}.try.${price.own ? "whyOwn" : "whyZone"}`, { zone: t(`${M}.zones.${price.zone}`), size: t(`${M}.sizes.${price.size}`) })}
                {price.raised ? ` ${t(`${M}.try.raised`, { qty: prices.types[type]!.raise_at })}` : ""}
              </dd>
            </div>
          </dl>
        )}
      </div>
    </SettingsSection>
  );
}

function Outcome({ name, value, note }: { name: string; value: string; note: string }) {
  return (
    <div>
      <dt className="text-label text-fg-muted">{name}</dt>
      <dd>
        <span className="block text-title text-fg">{value}</span>
        <span className="text-label text-fg-secondary">{note}</span>
      </dd>
    </div>
  );
}
