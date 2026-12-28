"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChoiceCard } from "@/components/ui/choice-card";
import { Button, ButtonLink, Input, LabeledField } from "@/components/ui/controls";
import { MapPinIcon, TruckIcon } from "@/components/ui/icons";
import { InlineError, InlineSuccess } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { SIZES, type Speed } from "@/lib/marketplace/delivery-prices";
import { formatMoney, formatPercent } from "@/lib/ui/format";
import { requestSelfDeliveryAction, saveDeliveryModeAction, saveZonePricesAction } from "@/server/actions/marketplace-seller";
import {
  bigDrops,
  cellKey,
  hasWorkingPrice,
  planPrice,
  priceHint,
  reachedZones,
  readPrices,
  selfState,
  startingPrice,
  storedPrice,
  type DeliveryPlan,
  type PlanPrice,
} from "./delivery-plan-model";
import { errorKey } from "./errors";

type Message = { ok: boolean; text: string };
type Props = { organizationId: string; plan: DeliveryPlan; onPlan: (plan: DeliveryPlan) => void };

const P = "marketplaceSeller.plan";
const CARD = "rounded-md border bg-surface p-md shadow-card";
const TONE = { danger: "text-danger", warning: "text-warning", muted: "text-fg-muted" } as const;

const Note = ({ message }: { message: Message | null }) =>
  message ? message.ok ? <InlineSuccess>{message.text}</InlineSuccess> : <InlineError>{message.text}</InlineError> : null;

/** Who delivers new orders. Delivering oneself needs Aladdin's approval unless it is open to everyone. */
export function WhoDelivers({ organizationId, plan, onPlan }: Props) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const state = selfState(plan);
  const starting = startingPrice(plan);

  const run = (action: () => ReturnType<typeof requestSelfDeliveryAction>, done: string) => {
    setMessage(null);
    start(async () => {
      const r = await action();
      if (!r.ok) {
        setMessage({ ok: false, text: t(errorKey(r.code)) });
        return;
      }
      onPlan(r.plan);
      setMessage({ ok: true, text: t(`${P}.${done}`) });
      router.refresh();
    });
  };
  const choose = (mode: "aladdin" | "self") => {
    if (mode !== plan.mode || mode !== plan.effective) run(() => saveDeliveryModeAction(organizationId, mode), "modeSaved");
  };

  return (
    <>
      <section className={CARD} aria-labelledby="delivery-who">
        <h2 id="delivery-who" className="flex items-center gap-sm text-title text-fg">
          <TruckIcon size={20} />
          {t(`${P}.who`)}
        </h2>
        <p className="mt-1 text-label text-fg-secondary">{t(`${P}.subtitle`)}</p>
        <div className="mt-md grid gap-sm sm:grid-cols-2">
          <ChoiceCard selected={plan.effective === "aladdin"} disabled={pending} title={t(`${P}.aladdin`)} description={t(`${P}.aladdinHint`)} onSelect={() => choose("aladdin")} />
          <ChoiceCard selected={plan.effective === "self"} disabled={pending || !plan.allowed} title={t(`${P}.self`)} description={t(`${P}.selfHint.${state}`)} onSelect={() => choose("self")} />
        </div>
        <div className="mt-sm flex flex-col items-start gap-sm empty:hidden">
          {plan.mode === "self" && plan.effective !== "self" ? <p className="text-body text-warning">{t(`${P}.stopped`)}</p> : null}
          {state === "refused" && plan.review_note ? <p dir="auto" className="break-words text-start text-body text-fg-secondary">{t(`${P}.note`, { note: plan.review_note })}</p> : null}
          {state === "none" || state === "refused" ? (
            <Button variant="outline" size="sm" disabled={pending} aria-busy={pending} onClick={() => run(() => requestSelfDeliveryAction(organizationId), "asked")}>
              {t(`${P}.${state === "refused" ? "askAgain" : "ask"}`)}
            </Button>
          ) : null}
          <Note message={message} />
        </div>
      </section>

      {plan.effective === "aladdin" ? (
        <section className={CARD} aria-labelledby="delivery-courier-price">
          <h2 id="delivery-courier-price" className="text-title text-fg">{t(`${P}.price`)}</h2>
          <p className="mt-1 text-body text-fg-secondary">
            {t(`${P}.priceNote`)}
            {starting ? ` ${t(`${P}.priceFrom`, { price: formatMoney(starting.price, locale), zone: t(`marketplaceDelivery.zones.${starting.zone}`) })}` : null}
          </p>
        </section>
      ) : null}
    </>
  );
}

/** The showroom's own prices, one per zone and size, beside what Aladdin's courier costs. Saved on their own. */
export function ZonePrices({ organizationId, plan, onPlan }: Props) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const id = useId();
  // Only what was typed: a price that is not here shows its stored value.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<Message | null>(null);
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const { changes, errors } = readPrices(plan, typed);
  const drops = bigDrops(plan, changes);
  const zones = reachedZones(plan);

  const save = () => {
    setAsking(false);
    setMessage(null);
    start(async () => {
      const r = await saveZonePricesAction(organizationId, changes);
      if (!r.ok) {
        setMessage({ ok: false, text: t(errorKey(r.code)) });
        return;
      }
      const waits = changes.some((c) => r.plan.zones.some((z) => z.zone === c.zone && planPrice(z, c.size, c.speed).pending_egp !== null));
      setTyped({});
      onPlan(r.plan);
      setMessage({ ok: true, text: t(`${P}.${waits ? "pricesWaiting" : "pricesSaved"}`) });
      router.refresh();
    });
  };

  const hintText = (p: PlanPrice, text: string | undefined) => {
    const { kind, tone, percent } = priceHint(p, text, plan);
    const line =
      kind === "change" ? (p.request_note ? t(`${P}.changeNote`, { note: p.request_note }) : t(`${P}.change`))
      : kind === "waiting" ? (p.live_egp === null ? t(`${P}.waiting`) : t(`${P}.waitingWorks`, { price: formatMoney(p.live_egp, locale) }))
      : kind === "above" ? t(`${P}.above`, { percent: formatPercent(percent, locale) })
      : kind === "willWait" ? t(`${P}.willWait`)
      : t(`${P}.usual`, { price: formatMoney(p.reference_egp, locale) });
    return { line, tone: TONE[tone] };
  };

  const grid = (speed: Speed) => (
    <div className="mt-md flex flex-col gap-md">
      {zones.map((zone) => {
        const name = `${id}-${zone.zone}-${speed}`;
        return (
          <div key={zone.zone} role="group" aria-labelledby={name} className="grid min-w-0 gap-sm border-t pt-md first:border-t-0 first:pt-0 desktop:grid-cols-[14rem_minmax(0,1fr)] desktop:gap-lg">
            <h3 id={name} className="text-body font-medium text-fg">{t(`marketplaceDelivery.zones.${zone.zone}`)}</h3>
            <div className="grid min-w-0 gap-sm sm:grid-cols-3">
              {SIZES.map((size) => {
                const key = cellKey(zone.zone, size, speed);
                const price = planPrice(zone, size, speed);
                const field = `${id}-${key}`;
                const error = errors[key];
                const hint = hintText(price, typed[key]);
                return (
                  <div key={size} className="flex min-w-0 flex-col gap-1.5">
                    <LabeledField label={t(`marketplaceDelivery.sizes.${size}`)} htmlFor={field}>
                      <Input
                        id={field}
                        inputMode="numeric"
                        dir="ltr"
                        autoComplete="off"
                        maxLength={9}
                        value={typed[key] ?? storedPrice(price) ?? ""}
                        aria-invalid={error !== undefined}
                        aria-describedby={`${field}-hint`}
                        onChange={(e) => {
                          setMessage(null);
                          setAsking(false);
                          setTyped((all) => ({ ...all, [key]: e.target.value }));
                        }}
                      />
                    </LabeledField>
                    <p id={`${field}-hint`} role={error ? "alert" : undefined} dir="auto" className={`break-words text-start text-label ${error ? "text-danger" : hint.tone}`}>
                      {error ? t(`${P}.${error}`) : hint.line}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <>
      <section className={CARD} aria-labelledby={`${id}-prices`}>
        <h2 id={`${id}-prices`} className="text-title text-fg">{t(`${P}.prices`)}</h2>
        {zones.length === 0 ? (
          <div className="mt-sm flex flex-col items-start gap-sm">
            <p className="text-body text-fg-secondary">{t(`${P}.noZones`)}</p>
            <ButtonLink href="/showroom/marketplace/areas" variant="accent">
              <MapPinIcon size={16} />
              {t("marketplaceSeller.delivery.addAreas")}
            </ButtonLink>
          </div>
        ) : (
          <>
            <p className="mt-1 text-label text-fg-secondary">{t(`${P}.pricesNote`)}</p>
            {hasWorkingPrice(plan) ? null : <p className="mt-sm text-body text-warning">{t(`${P}.noPrices`)}</p>}
            {grid("normal")}
            <p className="mt-md text-label text-fg-secondary">{t(`${P}.pricesRule`, { percent: formatPercent(plan.approve_percent, locale) })}</p>
          </>
        )}
      </section>
      {plan.fast && zones.length > 0 ? (
        <section className={CARD} aria-labelledby={`${id}-fast`}>
          <h2 id={`${id}-fast`} className="text-title text-fg">{t(`${P}.fast`)}</h2>
          <p className="mt-1 text-label text-fg-secondary">{t(`${P}.fastNote`)}</p>
          {grid("fast")}
        </section>
      ) : null}
      {asking ? (
        <div role="group" aria-labelledby={`${id}-drop`} className={CARD}>
          <h2 id={`${id}-drop`} className="text-title text-fg">{t(`${P}.dropTitle`)}</h2>
          <p className="mt-1 text-body text-fg-secondary">{t(`${P}.dropNote`)}</p>
          <ul className="mt-sm flex flex-col gap-1 text-body text-fg">
            {drops.map((d) => (
              <li key={cellKey(d.zone, d.size, d.speed)}>
                {t(`${P}.dropLine`, {
                  name: [t(`marketplaceDelivery.zones.${d.zone}`), t(`marketplaceDelivery.sizes.${d.size}`), ...(d.speed === "fast" ? [t("marketplaceDelivery.speeds.fast")] : [])].join(locale === "ar" ? "، " : ", "),
                  from: formatMoney(d.from, locale),
                  to: formatMoney(d.price_egp, locale),
                })}
              </li>
            ))}
          </ul>
          <div className="mt-md flex flex-wrap gap-sm">
            <Button variant="accent" onClick={save}>{t(`${P}.dropYes`)}</Button>
            <Button variant="outline" autoFocus onClick={() => setAsking(false)}>{t(`${P}.dropNo`)}</Button>
          </div>
        </div>
      ) : null}
      {zones.length > 0 && !asking ? (
        <div className="flex flex-wrap items-center gap-sm">
          <Button variant="accent" onClick={() => (drops.length > 0 ? setAsking(true) : save())} disabled={pending || changes.length === 0 || Object.keys(errors).length > 0} aria-busy={pending}>
            {pending ? t("marketplaceSeller.delivery.saving") : t(`${P}.savePrices`)}
          </Button>
          <Note message={message} />
        </div>
      ) : null}
    </>
  );
}
