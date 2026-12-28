import type { Locale } from "@/lib/i18n/locales";
import type { TranslateFn } from "@/lib/i18n/translate";
import { CITIES_BY_GOVERNORATE, GOVERNORATE_OPTIONS } from "@/lib/installer/location-data";
import { SIZES, type PlaceRule, type Zone } from "@/lib/marketplace/delivery-prices";
import { formatDate, formatMoney, formatNumber, formatPercent } from "@/lib/ui/format";

const M = "marketplaceDelivery";
/** A product type as the page names it; one that is not listed is shown by its key. */
export type TypeName = { key: string; name: string };
export type DeliveryChange = { key: string; from: unknown; to: unknown };

/** "Obour, Qalyubia", or the governorate alone. */
export function placeName(key: string, locale: Locale): string {
  const [governorate = "", city] = key.split("/");
  const parent = GOVERNORATE_OPTIONS.find((g) => g.value === governorate)?.[locale] ?? governorate;
  if (!city) return parent;
  return `${(CITIES_BY_GOVERNORATE[governorate] ?? []).find((c) => c.value === city)?.[locale] ?? city}${locale === "ar" ? "،" : ","} ${parent}`;
}

const list = (parts: string[], locale: Locale) => parts.join(locale === "ar" ? "، " : ", ");

function ruleText(rule: PlaceRule<number> | null, t: TranslateFn, locale: Locale): string {
  if (!rule) return t(`${M}.history.noRule`);
  if (rule.zone) return t(`${M}.places.ruleZone`, { zone: t(`${M}.zones.${rule.zone}`) });
  if (!rule.own) return t(`${M}.places.ruleOff`);
  const { own } = rule;
  const prices = SIZES.map((size) => t(`${M}.history.ownPrice`, { size: t(`${M}.sizes.${size}`), normal: own[size][0], fast: own[size][1] }));
  return `${t(`${M}.places.ruleOwn`)} (${list([...prices, t(`${M}.history.days`, { from: own.days[0], to: own.days[1] })], locale)})`;
}

/** One history line for one changed value of the price list. */
export function changeText({ key, from, to }: DeliveryChange, types: TypeName[], t: TranslateFn, locale: Locale): string {
  const [head, name = "", part = "", index] = key.split(".");
  const line = (field: string, text: (value: unknown) => string) => t("marketplacePayments.history.change", { field, from: text(from), to: text(to) });
  const number = (value: unknown) => formatNumber(value as number, locale);
  const money = (value: unknown) => (value === null ? t(`${M}.history.none`) : formatMoney(value as number, locale));
  const zone = (value: unknown) => t(`${M}.zones.${value as Zone}`);

  if (head === "zones") {
    if (part === "on") return line(t(`${M}.history.zoneOn`, { zone: zone(name) }), (v) => t(`${M}.choices.zone.${v}`));
    if (part === "days") return line(t(`${M}.history.zoneDays`, { zone: zone(name), end: t(`${M}.history.dayEnds.${index === "0" ? "from" : "to"}`) }), number);
    return line(t(`${M}.history.zonePrice`, { zone: zone(name), size: t(`${M}.sizes.${part}`), speed: t(`${M}.speeds.${index === "0" ? "normal" : "fast"}`) }), money);
  }
  if (head === "governorates") return line(placeName(name, locale), zone);
  if (head === "places") return line(placeName(name, locale), (v) => ruleText(v as PlaceRule<number> | null, t, locale));
  if (head === "types") {
    const type = types.find((x) => x.key === name)?.name ?? name;
    return part === "size" ? line(t(`${M}.history.typeSize`, { type }), (v) => t(`${M}.sizes.${v}`)) : line(t(`${M}.history.typeRaise`, { type }), number);
  }
  const field = t(`${M}.history.fields.${key.replace(".", "_")}`);
  if (key === "platform_offer.on") return line(field, (v) => t(`${M}.choices.offer.${v}`));
  if (key === "platform_offer.min_egp") return line(field, money);
  if (key === "platform_offer.max_showrooms") return line(field, number);
  if (key === "platform_offer.last_day") return line(field, (v) => (v === null ? t(`${M}.history.none`) : formatDate(v as string, locale)));
  if (key === "platform_offer.zones") return line(field, (v) => list((v as Zone[]).map(zone), locale) || t(`${M}.history.none`));
  if (key.endsWith("_percent")) return line(field, (v) => formatPercent(v as number, locale));
  return line(field, (v) => t(`${M}.choices.${key}.${v}`));
}
