"use client";

import { useId, useState } from "react";
import { Button, LabeledField, Select } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { ZONES, type PlaceRule, type Zone } from "@/lib/marketplace/delivery-prices";
import { cn } from "@/lib/ui/cn";
import { PriceFields, useDeliveryForm } from "./delivery-form-parts";
import { placeName } from "./delivery-text";
import { SettingsSection } from "./settings-parts";

const M = "marketplaceDelivery";
type Rule = Zone | "own" | "off";
const RULES: Rule[] = [...ZONES, "own", "off"];
const ruleOf = (place: PlaceRule<string>): Rule => place.zone ?? (place.own ? "own" : "off");

/** Which zone each governorate belongs to, and the places that differ from their governorate. */
export function DeliveryPlaces() {
  const { t, locale } = useI18n();
  const { draft, canManage, edit } = useDeliveryForm();
  const id = useId();
  const [moving, setMoving] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ governorate: string; city: string; rule: Rule } | null>(null);

  const ruleName = (rule: Rule) => (rule === "own" ? t(`${M}.places.ruleOwn`) : rule === "off" ? t(`${M}.places.ruleOff`) : t(`${M}.places.ruleZone`, { zone: t(`${M}.zones.${rule}`) }));
  // its own prices start from the prices it has now
  const setRule = (key: string, rule: Rule) =>
    edit((d) => {
      const { days, light, medium, heavy } = d.zones[d.governorates[key.split("/")[0]!] ?? "z1"];
      d.places[key] = rule === "off" ? { off: true } : rule === "own" ? { own: structuredClone({ days, light, medium, heavy }) } : { zone: rule };
    });
  const freeCities = (governorate: string) => (CITIES_BY_GOVERNORATE[governorate] ?? []).filter((c) => !(`${governorate}/${c.value}` in draft.places));

  return (
    <>
      <SettingsSection title={t(`${M}.places.title`)} note={t(`${M}.places.note`)}>
        {ZONES.map((zone) => {
          const members = GOVERNORATE_OPTIONS.filter((g) => draft.governorates[g.value] === zone);
          return (
            <div key={zone} role="group" aria-labelledby={`${id}-${zone}`} className="flex flex-col gap-sm border-t pt-md">
              <h3 id={`${id}-${zone}`} className="text-body font-medium text-fg">{t(`${M}.zones.${zone}`)}</h3>
              <div className="flex flex-wrap gap-sm">
                {members.map((g) => (
                  <button
                    key={g.value}
                    type="button"
                    disabled={!canManage}
                    aria-expanded={moving === g.value}
                    onClick={() => setMoving(moving === g.value ? null : g.value)}
                    className={cn(
                      "min-h-11 rounded-pill border px-md text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                      moving === g.value ? "border-accent bg-accent-solid/10 text-fg" : "border-strong text-fg enabled:hover:bg-surface-2/60",
                    )}
                  >
                    {g[locale]}
                  </button>
                ))}
                {members.length === 0 ? <p className="text-body text-fg-muted">{t(`${M}.places.empty`)}</p> : null}
              </div>
              {moving && draft.governorates[moving] === zone ? (
                <div className="flex flex-wrap items-center gap-sm rounded-md bg-surface-2 p-md">
                  <p className="text-body text-fg">{t(`${M}.places.move`, { place: placeName(moving, locale) })}</p>
                  {ZONES.filter((other) => other !== zone).map((other) => (
                    <Button key={other} variant="outline" size="sm" onClick={() => { edit((d) => { d.governorates[moving] = other; }); setMoving(null); }}>
                      {t(`${M}.zones.${other}`)}
                    </Button>
                  ))}
                  <Button variant="ghost" size="sm" onClick={() => setMoving(null)}>{t(`${M}.places.cancel`)}</Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </SettingsSection>

      <SettingsSection title={t(`${M}.places.special`)} note={t(`${M}.places.specialNote`)}>
        <ul className="flex flex-col gap-md">
          {Object.entries(draft.places).map(([key, place]) => {
            const name = placeName(key, locale);
            return (
              <li key={key} className="flex flex-col gap-sm border-t pt-md">
                <div className="flex flex-wrap items-end justify-between gap-sm">
                  <div className="min-w-0 flex-1 basis-56">
                    <LabeledField label={name} htmlFor={`${id}-${key}`}>
                      <Select id={`${id}-${key}`} value={ruleOf(place)} disabled={!canManage} onChange={(e) => setRule(key, e.target.value as Rule)}>
                        {RULES.map((rule) => <option key={rule} value={rule}>{ruleName(rule)}</option>)}
                      </Select>
                    </LabeledField>
                  </div>
                  {canManage ? (
                    <Button variant="outline" aria-label={t(`${M}.places.remove`, { place: name })} onClick={() => edit((d) => { delete d.places[key]; })}>
                      {t(`${M}.places.removeShort`)}
                    </Button>
                  ) : null}
                </div>
                {place.own ? (
                  <div role="group" aria-label={name} className="flex flex-col gap-md">
                    <div className="flex flex-col gap-1">
                      <p className="text-label text-fg-secondary">{t(`${M}.prices.normal`)}</p>
                      <PriceFields path={`places.${key}.own`} row={place.own} speed={0} days onEdit={(change) => edit((d) => change(d.places[key]!.own!))} />
                    </div>
                    {draft.fast_enabled ? (
                      <div className="flex flex-col gap-1">
                        <p className="text-label text-fg-secondary">{t(`${M}.prices.fast`)}</p>
                        <PriceFields path={`places.${key}.own`} row={place.own} speed={1} onEdit={(change) => edit((d) => change(d.places[key]!.own!))} />
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
        {Object.keys(draft.places).length === 0 ? <p className="text-body text-fg-muted">{t(`${M}.places.none`)}</p> : null}
        {!canManage ? null : adding ? (
          <div className="grid gap-md rounded-md bg-surface-2 p-md sm:grid-cols-3">
            <LabeledField label={t(`${M}.places.governorate`)} htmlFor={`${id}-new-gov`}>
              <Select id={`${id}-new-gov`} value={adding.governorate} onChange={(e) => setAdding({ ...adding, governorate: e.target.value, city: "" })}>
                {GOVERNORATE_OPTIONS.map((g) => <option key={g.value} value={g.value}>{g[locale]}</option>)}
              </Select>
            </LabeledField>
            <LabeledField label={t(`${M}.places.city`)} htmlFor={`${id}-new-city`}>
              <Select id={`${id}-new-city`} value={adding.city} onChange={(e) => setAdding({ ...adding, city: e.target.value })}>
                <option value="">{t(`${M}.places.choose`)}</option>
                {freeCities(adding.governorate).map((c) => <option key={c.value} value={c.value}>{c[locale]}</option>)}
              </Select>
            </LabeledField>
            <LabeledField label={t(`${M}.places.rule`)} htmlFor={`${id}-new-rule`}>
              <Select id={`${id}-new-rule`} value={adding.rule} onChange={(e) => setAdding({ ...adding, rule: e.target.value as Rule })}>
                {RULES.map((rule) => <option key={rule} value={rule}>{ruleName(rule)}</option>)}
              </Select>
            </LabeledField>
            <div className="flex flex-wrap gap-sm sm:col-span-3">
              <Button size="sm" disabled={!adding.city} onClick={() => { setRule(`${adding.governorate}/${adding.city}`, adding.rule); setAdding(null); }}>{t(`${M}.places.addConfirm`)}</Button>
              <Button size="sm" variant="ghost" onClick={() => setAdding(null)}>{t(`${M}.places.cancel`)}</Button>
            </div>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="self-start" onClick={() => setAdding({ governorate: "cairo", city: "", rule: "z1" })}>{t(`${M}.places.add`)}</Button>
        )}
      </SettingsSection>
    </>
  );
}
