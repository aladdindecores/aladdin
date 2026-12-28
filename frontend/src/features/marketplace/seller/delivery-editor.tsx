"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/lib/i18n/context";
import { Button, ButtonLink, Checkbox, Input } from "@/components/ui/controls";
import { CheckIcon, MapPinIcon, StorefrontIcon, TruckIcon } from "@/components/ui/icons";
import { saveSellerDeliveryTermsAction, setSellerPickupAction } from "@/server/actions/marketplace-seller";
import { errorKey } from "./errors";
import { placeLabel } from "./place-label";
import { formatMoney } from "@/lib/ui/format";
import { WhoDelivers, ZonePrices } from "./delivery-plan";
import { planPrice, startingPrice, type DeliveryPlan } from "./delivery-plan-model";
import { FreeShippingProducts } from "./free-shipping-products";
import {
  EMPTY_SETTINGS,
  priceRowsFrom,
  settingsFormFrom,
  toPrices,
  toSettings,
  validatePrices,
  validateSettings,
  type PriceField,
  type PriceProblem,
  type PriceRow,
  type SettingsForm,
  type SettingsProblem,
  type StoredRate,
  type StoredSettings,
} from "./delivery-model";

type Message = { ok: boolean; text: string };

const ROW_PROBLEM_KEY: Record<PriceField, string> = {
  fee: "rowFeeInvalid",
  duration: "rowDurationInvalid",
  nextDayFee: "rowNextDayFeeInvalid",
  freeMin: "rowFreeMinInvalid",
};
const SETTINGS_PROBLEM_KEY: Record<SettingsProblem, string> = {
  prep: "prepInvalid",
  freeMin: "freeMinInvalid",
  pickupNote: "pickupNoteInvalid",
};

/**
 * The showroom's delivery settings on one screen (the places themselves are chosen on the Delivery areas
 * page): preparation days, a free-shipping minimum, then for each covered place the fee,
 * how many days delivery takes, an optional next-day option with its fee and an optional own free-shipping
 * minimum. Everything is saved in one call and the database re-validates every value. Pickup from the
 * showroom is switched here too, and a checklist shows what still blocks publishing.
 *
 * While customers pay Aladdin (`plan.on`), the price of a place is no longer set here: Aladdin's courier has its own
 * price list, and a showroom that delivers itself prices zones (delivery-plan.tsx). The stored prices are kept.
 */
export function DeliveryEditor({
  organizationId,
  initialRates,
  initialPickup,
  initialSettings = EMPTY_SETTINGS,
  initialMissing = [],
  freeShippingCount = 0,
  plan: initialPlan,
}: {
  organizationId: string;
  initialRates: StoredRate[];
  initialPickup: boolean;
  initialSettings?: StoredSettings;
  initialMissing?: string[];
  freeShippingCount?: number;
  plan?: DeliveryPlan;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [rows, setRows] = useState<PriceRow[]>(() => priceRowsFrom(initialRates));
  const [form, setForm] = useState<SettingsForm>(() => settingsFormFrom(initialSettings));
  const [problems, setProblems] = useState<PriceProblem[]>([]);
  const [settingsProblems, setSettingsProblems] = useState<SettingsProblem[]>([]);
  const [message, setMessage] = useState<Message | null>(null);
  const [missing, setMissing] = useState<string[]>(initialMissing);
  // A change of who delivers changes what is missing: take the refreshed list from the server.
  const [seenMissing, setSeenMissing] = useState(initialMissing.join());
  if (seenMissing !== initialMissing.join()) {
    setSeenMissing(initialMissing.join());
    setMissing(initialMissing);
  }
  const [plan, setPlan] = useState(initialPlan?.on ? initialPlan : null);
  const [pickup, setPickup] = useState(initialPickup);
  const [pickupMessage, setPickupMessage] = useState<Message | null>(null);
  const [saving, startSave] = useTransition();
  const [switching, startSwitch] = useTransition();
  const d = (key: string) => t(`marketplaceSeller.delivery.${key}`);

  const label = (r: PriceRow) => placeLabel(r.governorate, r.area, locale, d("allAreas"));
  const unset = rows.filter((r) => r.fee.trim() === "").length;
  const self = plan?.effective === "self";
  const offers = !plan || self || plan.seller_offers;
  // With Aladdin's courier a place matters only for its own minimum: the showroom pays for that offer, so it stays visible.
  const listed = !plan || self ? rows : offers ? rows.filter((r) => r.freeMin !== "" || initialRates.some((x) => x.free_shipping_min_egp != null && x.governorate_key === r.governorate && (x.area_key ?? "") === r.area)) : [];
  const undated = rows.filter((r) => r.minDays.trim() === "" || r.maxDays.trim() === "").length;

  const touch = () => {
    setMessage(null);
    setProblems([]);
    setSettingsProblems([]);
  };
  const update = (key: string, patch: Partial<PriceRow>) => {
    touch();
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const setField = (patch: Partial<SettingsForm>) => {
    touch();
    setForm((f) => ({ ...f, ...patch }));
  };

  const save = () => {
    const foundRows = validatePrices(rows);
    const foundSettings = validateSettings(form);
    setProblems(foundRows);
    setSettingsProblems(foundSettings);
    setMessage(null);
    if (foundRows.length > 0 || foundSettings.length > 0) return;
    startSave(async () => {
      const r = await saveSellerDeliveryTermsAction(organizationId, toSettings(form), toPrices(rows));
      if (!r.ok) {
        setMessage({ ok: false, text: t(errorKey(r.code)).replace("{detail}", r.detail ?? "") });
        return;
      }
      setMissing(r.missing);
      setMessage({ ok: true, text: d("saved") });
      router.refresh();
    });
  };

  const switchPickup = (enabled: boolean) => {
    setPickupMessage(null);
    startSwitch(async () => {
      const r = await setSellerPickupAction(organizationId, enabled);
      if (!r.ok) {
        setPickupMessage({ ok: false, text: t(errorKey(r.code)) });
        return;
      }
      setPickup(r.pickupAvailable);
      setPickupMessage({ ok: true, text: d("pickupSaved") });
      router.refresh();
    });
  };

  const card = "rounded-md border bg-surface p-md shadow-card";
  const freeMinField = (
    <label className="flex flex-col gap-1 text-label text-fg">
      {plan ? t("marketplaceSeller.plan.offerMin") : d("freeMin")}
      <Input
        id="free-min"
        inputMode="decimal"
        dir="ltr"
        value={form.freeMin}
        placeholder={d("notSet")}
        aria-invalid={settingsProblems.includes("freeMin") || undefined}
        onChange={(e) => setField({ freeMin: e.target.value })}
      />
      <span className="text-caption text-fg-secondary">{plan ? t("marketplaceSeller.plan.offerMinHint") : d("freeMinHint")}</span>
    </label>
  );
  const hasProblem = (i: number, field: PriceField) => problems.some((p) => p.row === i + 1 && p.field === field);

  return (
    <div className="flex flex-col gap-lg">
      <section
        className={`${card} ${missing.length === 0 ? "border-success" : "border-warning"}`}
        aria-labelledby="delivery-readiness"
      >
        <h2 id="delivery-readiness" className="flex items-center gap-sm text-title text-fg">
          {missing.length === 0 ? <CheckIcon size={20} /> : <TruckIcon size={20} />}
          {missing.length === 0 ? d("readyTitle") : d("missingTitle")}
        </h2>
        {missing.length === 0 ? (
          <p className="mt-1 text-label text-fg-secondary">{d("readyHint")}</p>
        ) : (
          <ul className="mt-sm flex list-disc flex-col gap-1 ps-lg text-label text-fg-secondary">
            {missing.map((code) => (
              <li key={code}>{d(`missing.${code}`)}</li>
            ))}
          </ul>
        )}
      </section>

      {plan ? <WhoDelivers organizationId={organizationId} plan={plan} onPlan={setPlan} /> : null}

      <section className={card} aria-labelledby="delivery-settings">
        <h2 id="delivery-settings" className="flex items-center gap-sm text-title text-fg">
          <TruckIcon size={20} />
          {d("settingsTitle")}
        </h2>
        <p className="mt-1 text-label text-fg-secondary">{d("settingsHint")}</p>
        <div className="mt-md grid gap-md tablet:grid-cols-2">
          <label className="flex flex-col gap-1 text-label text-fg">
            {d("prepDays")}
            <Input
              id="prep-days"
              inputMode="numeric"
              dir="ltr"
              maxLength={2}
              value={form.prep}
              aria-invalid={settingsProblems.includes("prep") || undefined}
              onChange={(e) => setField({ prep: e.target.value })}
            />
            <span className="text-caption text-fg-secondary">{d("prepDaysHint")}</span>
          </label>
          {plan ? null : freeMinField}
        </div>
        {settingsProblems.length > 0 ? (
          <ul role="alert" className="mt-md flex flex-col gap-1 text-label text-danger">
            {settingsProblems.map((p) => (
              <li key={p}>{d(SETTINGS_PROBLEM_KEY[p])}</li>
            ))}
          </ul>
        ) : null}
      </section>

      {plan && self ? <ZonePrices organizationId={organizationId} plan={plan} onPlan={setPlan} /> : null}

      {plan ? (
        <section className={card} aria-labelledby="delivery-offer">
          <h2 id="delivery-offer" className="text-title text-fg">{t("marketplaceSeller.plan.offer")}</h2>
          {offers ? (
            <div className="mt-md flex flex-col gap-sm">
              {freeMinField}
              <p className="text-body text-fg-secondary">
                {self ? t("marketplaceSeller.plan.offerSelf") : t("marketplaceSeller.plan.offerAladdin", { price: formatMoney(offerExample(plan), locale) })}
              </p>
            </div>
          ) : (
            <p className="mt-1 text-body text-fg-secondary">{t("marketplaceSeller.plan.offerClosed")}</p>
          )}
        </section>
      ) : null}

      {!plan || self || listed.length > 0 ? (
        <section className={card} aria-labelledby="delivery-prices">
          <div className="flex flex-wrap items-start justify-between gap-sm">
            <div>
              <h2 id="delivery-prices" className="flex items-center gap-sm text-title text-fg">
                <MapPinIcon size={20} />
                {plan ? t(`marketplaceSeller.plan.${self ? "places" : "offerPlaces"}`) : d("termsTitle")}
              </h2>
              {plan && !self ? null : <p className="mt-1 text-label text-fg-secondary">{plan ? t("marketplaceSeller.plan.placesNote") : d("rules")}</p>}
            </div>
            {rows.length > 0 ? (
              <ButtonLink href="/showroom/marketplace/areas" variant="outline" size="sm">
                <MapPinIcon size={16} />
                {d("editAreas")}
              </ButtonLink>
            ) : null}
          </div>

          {rows.length === 0 ? (
            <div className="mt-md flex flex-col items-start gap-sm rounded-sm border border-dashed p-md">
              <p className="text-body text-fg-secondary">{d("empty")}</p>
              <ButtonLink href="/showroom/marketplace/areas" variant="accent">
                <MapPinIcon size={16} />
                {d("addAreas")}
              </ButtonLink>
            </div>
          ) : (
            <ul className="mt-md flex flex-col gap-sm">
              {listed.map((r) => {
                const i = rows.indexOf(r);
                return (
                  <li key={r.key} className="flex flex-col gap-sm rounded-sm border p-sm">
                    {plan ? (
                      <h3 className="min-w-0 text-body font-medium text-fg">{label(r)}</h3>
                    ) : (
                      <label htmlFor={`fee-${r.key}`} className="min-w-0 text-body font-medium text-fg">
                        {label(r)}
                      </label>
                    )}
                    <div className={plan ? "grid items-end gap-sm tablet:grid-cols-3" : "grid gap-sm tablet:grid-cols-4"}>
                      {plan ? null : (
                        <label className="flex flex-col gap-1 text-caption text-fg-secondary">
                          {d("fee")}
                          <Input
                            id={`fee-${r.key}`}
                            inputMode="decimal"
                            dir="ltr"
                            value={r.fee}
                            placeholder={d("notSet")}
                            aria-label={`${label(r)} — ${d("fee")}`}
                            aria-invalid={hasProblem(i, "fee") || undefined}
                            onChange={(e) => update(r.key, { fee: e.target.value })}
                          />
                        </label>
                      )}
                      {plan && !self ? null : (
                        <>
                          <label className="flex flex-col gap-1 text-caption text-fg-secondary">
                            {d("durationFrom")}
                            <Input
                              inputMode="numeric"
                              dir="ltr"
                              maxLength={2}
                              value={r.minDays}
                              placeholder={d("notSet")}
                              aria-label={`${label(r)} — ${d("durationFrom")}`}
                              aria-invalid={hasProblem(i, "duration") || undefined}
                              onChange={(e) => update(r.key, { minDays: e.target.value })}
                            />
                          </label>
                          <label className="flex flex-col gap-1 text-caption text-fg-secondary">
                            {d("durationTo")}
                            <Input
                              inputMode="numeric"
                              dir="ltr"
                              maxLength={2}
                              value={r.maxDays}
                              placeholder={d("notSet")}
                              aria-label={`${label(r)} — ${d("durationTo")}`}
                              aria-invalid={hasProblem(i, "duration") || undefined}
                              onChange={(e) => update(r.key, { maxDays: e.target.value })}
                            />
                          </label>
                        </>
                      )}
                      <label className="flex flex-col gap-1 text-caption text-fg-secondary">
                        {d("areaFreeMin")}
                        <Input
                          inputMode="decimal"
                          dir="ltr"
                          value={r.freeMin}
                          placeholder={d("notSet")}
                          aria-label={`${label(r)} — ${d("areaFreeMin")}`}
                          aria-invalid={hasProblem(i, "freeMin") || undefined}
                          onChange={(e) => update(r.key, { freeMin: e.target.value })}
                        />
                      </label>
                    </div>
                    {plan ? null : (
                      <div className="flex flex-wrap items-end gap-md">
                        <Checkbox
                          id={`nd-${r.key}`}
                          name={`nd-${r.key}`}
                          checked={r.nextDay}
                          onChange={(on) => update(r.key, { nextDay: on, nextDayFee: on ? r.nextDayFee : "" })}
                        >
                          {d("nextDay")}
                        </Checkbox>
                        {r.nextDay ? (
                          <label className="flex w-44 flex-col gap-1 text-caption text-fg-secondary">
                            {d("nextDayFee")}
                            <Input
                              inputMode="decimal"
                              dir="ltr"
                              value={r.nextDayFee}
                              aria-label={`${label(r)} — ${d("nextDayFee")}`}
                              aria-invalid={hasProblem(i, "nextDayFee") || undefined}
                              onChange={(e) => update(r.key, { nextDayFee: e.target.value })}
                            />
                          </label>
                        ) : null}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {problems.length > 0 ? (
            <ul role="alert" className="mt-md flex flex-col gap-1 text-label text-danger">
              {problems.map((p, n) => (
                <li key={`${p.row}-${p.field}-${n}`}>{d(ROW_PROBLEM_KEY[p.field ?? "fee"]).replace("{place}", label(rows[p.row - 1]!))}</li>
              ))}
            </ul>
          ) : null}
          {plan && self && undated > 0 ? <p className="mt-md text-body text-warning">{t("marketplaceSeller.plan.noDays", { n: undated })}</p> : null}
        </section>
      ) : null}

      <section className={card} aria-labelledby="delivery-pickup">
        <h2 id="delivery-pickup" className="flex items-center gap-sm text-title text-fg">
          <StorefrontIcon size={20} />
          {d("pickupTitle")}
        </h2>
        <p className="mt-1 text-label text-fg-secondary">{d("pickupHint")}</p>
        <div className="mt-md flex flex-col gap-md">
          <Checkbox id="seller-pickup" name="pickup" checked={pickup} onChange={(on) => switchPickup(on)}>
            {d("pickupLabel")}
          </Checkbox>
          {switching ? <span className="sr-only" role="status">{d("saving")}</span> : null}
          {pickupMessage ? (
            <p role={pickupMessage.ok ? "status" : "alert"} className={pickupMessage.ok ? "text-label text-success" : "text-label text-danger"}>
              {pickupMessage.text}
            </p>
          ) : null}
          <label className="flex flex-col gap-1 text-label text-fg">
            {d("pickupNote")}
            <Input
              id="pickup-note"
              maxLength={300}
              value={form.pickupNote}
              aria-invalid={settingsProblems.includes("pickupNote") || undefined}
              onChange={(e) => setField({ pickupNote: e.target.value })}
            />
            <span className="text-caption text-fg-secondary">{d("pickupNoteHint")}</span>
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-sm">
        <Button variant="accent" onClick={save} disabled={saving} aria-busy={saving}>
          {saving ? d("saving") : d("save")}
        </Button>
        {!plan && rows.length > 0 && unset > 0 ? <span className="text-label text-fg-secondary">{d("unpriced").replace("{n}", String(unset))}</span> : null}
        {message ? (
          <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-label text-success" : "text-label text-danger"}>
            {message.text}
          </p>
        ) : null}
      </div>

      {offers ? <FreeShippingProducts organizationId={organizationId} initialCount={freeShippingCount} /> : null}
    </div>
  );
}

/** Aladdin's normal price of a medium order in the zone where delivery starts: a realistic deduction. */
function offerExample(plan: DeliveryPlan): number {
  const zone = plan.zones.find((z) => z.zone === startingPrice(plan)?.zone) ?? plan.zones[0]!;
  return planPrice(zone, "medium", "normal").reference_egp;
}
