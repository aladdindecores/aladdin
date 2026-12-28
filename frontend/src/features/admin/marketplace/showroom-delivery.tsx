"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button, ButtonLink, LabeledField, Select, Textarea } from "@/components/ui/controls";
import { Badge, InlineError, SectionTitle } from "@/components/ui/primitives";
import { showToast } from "@/components/ui/toast";
import { useI18n } from "@/lib/i18n/context";
import { ZONES } from "@/lib/marketplace/delivery-prices";
import { cn } from "@/lib/ui/cn";
import { formatMoney, formatNumber } from "@/lib/ui/format";
import { reviewSelfDeliveryAction, reviewZonePriceAction, type DeliveryResult } from "@/server/actions/marketplace-delivery-prices";
import { SettingsSection } from "./settings-parts";
import { PRICE_STATES, priceState, type PriceState, type Showroom, type ShowroomPrice } from "./showroom-delivery-model";

const M = "marketplaceDelivery";
const S = `${M}.showrooms`;
const TONES = { waiting: "danger", high: "warning", asked: "warning", accepted: "success", fine: "neutral" } as const;
const REQUEST_ORDER = { asked: 0, approved: 1, none: 1, refused: 2 } as const;
const REQUEST_TONES = { asked: "warning", approved: "success", none: "neutral", refused: "danger" } as const;

/** An approval: no words needed, so it is one press. */
function Approve({ name, run }: { name: string; run: () => Promise<DeliveryResult> }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button
        size="sm"
        aria-label={t(`${S}.approveName`, { name })}
        disabled={pending}
        aria-busy={pending}
        onClick={() => {
          setError(null);
          start(async () => {
            const result = await run().catch(() => ({ ok: false, code: `${M}.errors.unavailable` }));
            if (!result.ok) return setError(t(result.code));
            showToast(t(result.code));
            router.refresh();
          });
        }}
      >
        {t(`${S}.approve`)}
      </Button>
      {error ? <div className="basis-full"><InlineError>{error}</InlineError></div> : null}
    </>
  );
}

/** A decision the showroom reads the reason of. */
function WithNote({ trigger, title, body, run }: { trigger: string; title: string; body: string; run: (note: string) => Promise<DeliveryResult> }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <ConfirmDialog
      trigger={trigger}
      triggerVariant="outline"
      title={title}
      body={body}
      confirmLabel={t(`${S}.send`)}
      confirmVariant="primary"
      formAction={(_, form) => run(String(form.get("note") ?? "")).catch(() => ({ ok: false, code: `${M}.errors.unavailable` }))}
    >
      <LabeledField label={t(`${S}.note`)} htmlFor={id} hint={t(`${S}.noteHint`)}>
        <Textarea id={id} name="note" dir="auto" required minLength={3} maxLength={500} />
      </LabeledField>
    </ConfirmDialog>
  );
}

/** Showrooms that deliver themselves: who may, and what they charge against our prices. */
export function ShowroomDelivery({ showrooms, canReview }: { showrooms: Showroom[]; canReview: boolean }) {
  const { t, locale } = useI18n();
  const id = useId();
  const [state, setState] = useState<"all" | PriceState>("all");
  const [zone, setZone] = useState("");
  const [showroom, setShowroom] = useState("");

  const requests = showrooms.filter((s) => s.request !== "none" || s.effective === "self").sort((a, b) => REQUEST_ORDER[a.request] - REQUEST_ORDER[b.request]);
  const rows = showrooms
    .flatMap((s) => s.prices.map((price) => ({ s, price, state: priceState(price) })))
    .sort((a, b) => PRICE_STATES.indexOf(a.state) - PRICE_STATES.indexOf(b.state) || (b.price.percent ?? 0) - (a.price.percent ?? 0));
  const inScope = rows.filter((r) => (!zone || r.price.zone === zone) && (!showroom || r.s.organization_id === showroom));
  const shown = inScope.filter((r) => state === "all" || r.state === state);
  const separator = locale === "ar" ? "، " : ", ";
  const percent = (value: number) => formatNumber(Math.abs(value) / 100, locale, { style: "percent", maximumFractionDigits: 1 });
  const against = (price: ShowroomPrice) => (price.percent === null ? "" : price.percent === 0 ? t(`${S}.same`) : t(`${S}.${price.percent > 0 ? "higher" : "lower"}`, { percent: percent(price.percent) }));

  return (
    <div className="flex flex-col gap-lg">
      <SettingsSection title={t(`${S}.requests`)}>
        {requests.length === 0 ? <p className="text-body text-fg-secondary">{t(`${S}.noRequests`)}</p> : (
          <ul className="flex flex-col divide-y" data-testid="showroom-requests">
            {requests.map((s) => (
              <li key={s.organization_id} className="flex flex-wrap items-center justify-between gap-md py-md first:pt-0 last:pb-0">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-sm">
                    <h3 className="break-words text-body font-medium text-fg">{s.name}</h3>
                    <Badge tone={REQUEST_TONES[s.request]}>{t(`${S}.request.${s.request}`)}</Badge>
                  </div>
                  <p className="text-label text-fg-secondary">{t(`${S}.${s.effective === "self" ? "uses" : "usesNot"}`)}</p>
                  {s.review_note ? <p dir="auto" className="break-words text-start text-label text-fg-secondary">{t(`${S}.noteSent`, { note: s.review_note })}</p> : null}
                </div>
                {canReview ? (
                  <div className="flex flex-wrap gap-sm">
                    {s.request === "asked" || s.request === "refused" ? <Approve name={s.name} run={() => reviewSelfDeliveryAction(s.organization_id, true, "")} /> : null}
                    {s.request === "refused" ? null : (
                      <WithNote
                        trigger={t(`${S}.${s.request === "asked" ? "refuse" : "stop"}`)}
                        title={t(`${S}.refuseTitle`, { name: s.name })}
                        body={t(`${S}.refuseBody`)}
                        run={(note) => reviewSelfDeliveryAction(s.organization_id, false, note)}
                      />
                    )}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </SettingsSection>

      <section className="flex flex-col gap-md">
        <SectionTitle>{t(`${S}.prices`)}</SectionTitle>
        {rows.length === 0 ? <p className="text-body text-fg-secondary">{t(`${S}.emptyAll`)}</p> : (
          <>
            <div role="group" aria-label={t(`${S}.filterStatus`)} className="flex flex-wrap gap-sm">
              {(["all", ...PRICE_STATES] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={state === name}
                  onClick={() => setState(name)}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-pill border px-md text-body text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                    state === name ? "border-accent bg-accent-solid/15 font-medium" : "border-strong hover:bg-surface-2/60",
                  )}
                >
                  {t(`${S}.status.${name}`)}
                  <span className="tabular-nums text-fg-secondary">{formatNumber(inScope.filter((r) => name === "all" || r.state === name).length, locale)}</span>
                </button>
              ))}
            </div>
            <div className="grid gap-md sm:grid-cols-2 lg:max-w-2xl">
              <LabeledField label={t(`${S}.zone`)} htmlFor={`${id}-zone`}>
                <Select id={`${id}-zone`} value={zone} onChange={(e) => setZone(e.target.value)}>
                  <option value="">{t(`${S}.anyZone`)}</option>
                  {ZONES.map((z) => <option key={z} value={z}>{t(`${M}.zones.${z}`)}</option>)}
                </Select>
              </LabeledField>
              <LabeledField label={t(`${S}.showroom`)} htmlFor={`${id}-showroom`}>
                <Select id={`${id}-showroom`} value={showroom} onChange={(e) => setShowroom(e.target.value)}>
                  <option value="">{t(`${S}.anyShowroom`)}</option>
                  {showrooms.filter((s) => s.prices.length).map((s) => <option key={s.organization_id} value={s.organization_id}>{s.name}</option>)}
                </Select>
              </LabeledField>
            </div>
            {shown.length === 0 ? <p className="text-body text-fg-secondary">{t(`${S}.empty`)}</p> : (
              <ul className="flex flex-col divide-y border-y" data-testid="showroom-prices">
                {shown.map(({ s, price, state: rowState }) => {
                  const name = [t(`${M}.zones.${price.zone}`), t(`${M}.sizes.${price.size}`), ...(price.speed === "fast" ? [t(`${M}.speeds.fast`)] : [])].join(separator);
                  const target = { organizationId: s.organization_id, zone: price.zone, size: price.size, speed: price.speed, revision: price.revision };
                  return (
                    <li key={`${s.organization_id}.${price.zone}.${price.size}.${price.speed}`} className="grid gap-md py-md sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.8fr)] lg:items-center">
                      <div className="min-w-0">
                        <h3 className="break-words text-body font-medium text-fg">{s.name}</h3>
                        <p className="text-label text-fg-secondary">{name}</p>
                      </div>
                      <div>
                        <p className="text-body font-medium text-fg">{formatMoney(price.pending_egp ?? price.live_egp, locale)}</p>
                        <p className="text-label text-fg-secondary">{t(`${S}.ours`, { price: formatMoney(price.reference_egp, locale) })}</p>
                        {price.pending_egp !== null && price.live_egp !== null ? <p className="text-label text-fg-secondary">{t(`${S}.worksNow`, { price: formatMoney(price.live_egp, locale) })}</p> : null}
                      </div>
                      <div className="flex flex-col items-start gap-1">
                        <p className="text-body text-fg">{against(price)}</p>
                        <Badge tone={TONES[rowState]}>{t(`${S}.status.${rowState}`)}</Badge>
                        {price.request_note ? <p dir="auto" className="break-words text-start text-label text-fg-secondary">{t(`${S}.noteSent`, { note: price.request_note })}</p> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-sm lg:justify-end">
                        {canReview && price.pending_egp !== null ? <Approve name={`${s.name}${separator}${name}`} run={() => reviewZonePriceAction(target, "approve", "")} /> : null}
                        {canReview && rowState !== "asked" && rowState !== "fine" ? (
                          <WithNote trigger={t(`${S}.ask`)} title={t(`${S}.askTitle`, { name: s.name })} body={`${name}. ${t(`${S}.askBody`)}`} run={(note) => reviewZonePriceAction(target, "ask_change", note)} />
                        ) : null}
                        {s.phone ? <ButtonLink href={`tel:${s.phone}`} variant="outline" size="sm">{t(`${S}.call`)}</ButtonLink> : s.email ? <ButtonLink href={`mailto:${s.email}`} variant="outline" size="sm">{t(`${S}.email`)}</ButtonLink> : null}
                        {!s.phone && s.email && !s.email_confirmed ? <p className="text-label text-fg-secondary">{t(`${S}.emailUnconfirmed`)}</p> : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </section>
    </div>
  );
}
