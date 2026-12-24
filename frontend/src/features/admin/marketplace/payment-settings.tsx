"use client";

import { useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChoiceCard } from "@/components/ui/choice-card";
import { Button, Input, LabeledField, Select } from "@/components/ui/controls";
import { Card, InlineError, SectionTitle } from "@/components/ui/primitives";
import { showToast } from "@/components/ui/toast";
import { useI18n } from "@/lib/i18n/context";
import {
  BEARERS,
  EXAMPLE_ORDER,
  PAYMENT_NUMBER_LIMITS,
  RETURN_PERIOD_DAYS,
  parseSettingNumber,
  settingsExample,
  type PaymentNumberKey,
  type PaymentSettings,
} from "@/lib/marketplace/payment-settings";
import { formatDate, formatMoney } from "@/lib/ui/format";
import { savePaymentSettingsAction } from "@/server/actions/marketplace-payment-settings";

const NUMBER_KEYS = Object.keys(PAYMENT_NUMBER_LIMITS) as PaymentNumberKey[];
const M = "marketplacePayments";

/** The options of each choice, in reading order, with the ones that carry a hint. */
const CHOICES = {
  payout_cycle: { options: ["daily", "weekly_thursday", "twice_monthly", "monthly"], hints: [] },
  self_delivery: { options: ["none", "approved", "all"], hints: ["approved"] },
  auto_deduct: { options: [true, false], hints: [true, false] },
  owed_action: { options: ["stop_cash", "stop_selling", "notice"], hints: ["stop_cash"] },
  cash_refund_by: { options: ["aladdin", "seller"], hints: ["aladdin", "seller"] },
  deposit_enabled: { options: [true, false], hints: [true] },
  pickup_enabled: { options: [true, false], hints: [true] },
  change_mind_deduct: { options: ["both", "return_only", "none"], hints: ["none"] },
} as const satisfies { [K in keyof PaymentSettings]?: { options: readonly PaymentSettings[K][]; hints: readonly PaymentSettings[K][] } };
type ChoiceKey = keyof typeof CHOICES;
type BearerKey = "change_mind_bearer" | "refused_bearer" | "defect_bearer" | "damage_bearer";

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-md">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-title text-fg">{title}</h2>
        {note ? <p className="text-body text-fg-secondary">{note}</p> : null}
      </div>
      {children}
    </Card>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-sm border-t pt-md first-of-type:border-t-0 first-of-type:pt-0">
      <h3 className="text-body font-medium text-fg">{title}</h3>
      {children}
    </div>
  );
}

/**
 * The Marketplace payment rules (ADR-0046). One document, saved whole as the next version; key this form on `version`
 * so a successful save starts again from what is stored.
 */
export function PaymentSettingsForm({ settings, version, canManage, today }: { settings: PaymentSettings; version: number; canManage: boolean; today: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const id = useId();
  const [choices, setChoices] = useState(settings);
  const [typed, setTyped] = useState(() => Object.fromEntries(NUMBER_KEYS.map((k) => [k, String(settings[k])])) as Record<PaymentNumberKey, string>);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const read = (key: PaymentNumberKey): number | null => {
    const { min, max, decimals } = PAYMENT_NUMBER_LIMITS[key];
    const n = parseSettingNumber(typed[key], decimals);
    if (n !== null && n >= min && n <= max) return n;
    // a hidden percentage can never block the save: the stored one is kept
    return key === "deposit_percent" && !choices.deposit_enabled ? settings.deposit_percent : null;
  };
  const numbers = Object.fromEntries(NUMBER_KEYS.map((k) => [k, read(k)])) as Record<PaymentNumberKey, number | null>;
  const draft = NUMBER_KEYS.every((k) => numbers[k] !== null) ? ({ ...choices, ...numbers } as PaymentSettings) : null;
  const changed = draft !== null && (Object.keys(draft) as (keyof PaymentSettings)[]).some((k) => draft[k] !== settings[k]);
  const example = draft ? settingsExample(draft, today) : null;

  const save = () => {
    if (!draft) return;
    setError(null);
    start(async () => {
      const result = await savePaymentSettingsAction(draft, version, reason.trim()).catch(() => ({ ok: false, code: `${M}.errors.unavailable` }));
      if (!result.ok) return setError(t(result.code));
      showToast(t(result.code));
      router.refresh();
    });
  };

  const number = (key: PaymentNumberKey, unit: string, hint?: string) => {
    const { min, max, decimals } = PAYMENT_NUMBER_LIMITS[key];
    const invalid = numbers[key] === null;
    const described = [invalid ? `${id}-${key}-error` : "", `${id}-${key}-unit`, hint ? `${id}-${key}-hint` : ""].filter(Boolean).join(" ");
    return (
      <div className="flex flex-col gap-1.5">
        <LabeledField label={t(`${M}.questions.${key}`)} htmlFor={`${id}-${key}`}>
          <div className="flex items-center gap-sm">
            <div className="w-32">
              <Input
                id={`${id}-${key}`}
                inputMode={decimals ? "decimal" : "numeric"}
                autoComplete="off"
                maxLength={12}
                value={typed[key]}
                disabled={!canManage}
                aria-invalid={invalid}
                aria-describedby={described}
                onChange={(e) => setTyped((now) => ({ ...now, [key]: e.target.value }))}
              />
            </div>
            <span id={`${id}-${key}-unit`} className="text-body text-fg-secondary">{t(`${M}.units.${unit}`)}</span>
          </div>
        </LabeledField>
        {hint ? <p id={`${id}-${key}-hint`} className="text-label text-fg-muted">{hint}</p> : null}
        {invalid ? (
          <p id={`${id}-${key}-error`} role="alert" className="text-label text-danger">
            {t(`${M}.${decimals ? "rangeDecimal" : "rangeWhole"}`, { min, max })}
          </p>
        ) : null}
      </div>
    );
  };

  const choice = (key: ChoiceKey) => {
    const { options, hints } = CHOICES[key] as { options: readonly (string | boolean)[]; hints: readonly (string | boolean)[] };
    return (
      <fieldset className="flex min-w-0 flex-col gap-1.5">
        <legend className="mb-1.5 text-label font-medium text-fg-secondary">{t(`${M}.questions.${key}`)}</legend>
        <div className="grid gap-sm sm:grid-cols-2">
          {options.map((option) => (
            <ChoiceCard
              key={String(option)}
              selected={choices[key] === option}
              disabled={!canManage}
              badge={!canManage && choices[key] === option ? t("onboarding.accountType.selected") : undefined}
              title={t(`${M}.choices.${key}.${option}`)}
              description={hints.includes(option) ? t(`${M}.choiceHints.${key}.${option}`) : undefined}
              onSelect={() => setChoices((now) => ({ ...now, [key]: option }))}
            />
          ))}
        </div>
      </fieldset>
    );
  };

  const bearer = (key: BearerKey) => (
    <LabeledField label={t(`${M}.questions.${key}`)} htmlFor={`${id}-${key}`}>
      <Select id={`${id}-${key}`} value={choices[key]} disabled={!canManage} onChange={(e) => setChoices((now) => ({ ...now, [key]: e.target.value as PaymentSettings[BearerKey] }))}>
        {BEARERS.map((who) => (
          <option key={who} value={who}>{t(`${M}.choices.bearer.${who}`)}</option>
        ))}
      </Select>
    </LabeledField>
  );

  return (
    <form
      className="flex flex-col gap-lg"
      data-testid="payment-settings-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && reason.trim().length >= 3 && !pending) save();
      }}
    >
      <div className="grid items-start gap-lg lg:grid-cols-2">
        <Section title={t(`${M}.cards.commission`)} note={t(`${M}.notes.commission`)}>{number("commission_percent", "percent")}</Section>
        <Section title={t(`${M}.cards.payout`)}>
          {number("hold_days", "days")}
          {numbers.hold_days !== null && numbers.hold_days < RETURN_PERIOD_DAYS ? (
            <p role="status" className="text-label text-warning">{t(`${M}.notes.shortHold`, { days: RETURN_PERIOD_DAYS })}</p>
          ) : null}
          {choice("payout_cycle")}
        </Section>
        <Section title={t(`${M}.cards.delivery`)}>{choice("self_delivery")}</Section>
        <Section title={t(`${M}.cards.sellerCash`)} note={t(`${M}.notes.sellerCash`)}>
          {choice("auto_deduct")}
          {number("max_owed_egp", "egp")}
          {number("owed_grace_days", "days")}
          {choice("owed_action")}
        </Section>
        <Section title={t(`${M}.cards.cashReturn`)}>
          {choice("cash_refund_by")}
          {number("cash_refund_days", "days")}
        </Section>
        <Section title={t(`${M}.cards.shipping`)}>
          <Group title={t(`${M}.groups.changeMind`)}>
            {choice("change_mind_deduct")}
            {choices.change_mind_deduct === "both" ? null : bearer("change_mind_bearer")}
          </Group>
          <Group title={t(`${M}.groups.refused`)}>
            {bearer("refused_bearer")}
            {number("refused_cash_limit", "times", t(`${M}.notes.refusedLimit`))}
          </Group>
          <Group title={t(`${M}.groups.faulty`)}>
            <p className="text-body text-fg-secondary">{t(`${M}.notes.fullRefund`)}</p>
            {bearer("defect_bearer")}
            {bearer("damage_bearer")}
          </Group>
        </Section>
        <Section title={t(`${M}.cards.deposit`)}>
          {choice("deposit_enabled")}
          {choices.deposit_enabled ? number("deposit_percent", "percent") : null}
        </Section>
        <Section title={t(`${M}.cards.pickup`)}>{choice("pickup_enabled")}</Section>
      </div>

      <section className="flex flex-col gap-sm">
        <SectionTitle>{t(`${M}.cards.example`)}</SectionTitle>
        <Card pad="sm" className="text-body text-fg">
          <div aria-live="polite" className="flex flex-col gap-sm">
            {example ? (
              <>
                <p>{t(`${M}.example.dates`, { delivered: formatDate(today, locale), holdEnds: formatDate(example.holdEnds, locale), payoutOn: formatDate(example.payoutOn, locale) })}</p>
                <p>{t(`${M}.example.commission`, { products: formatMoney(EXAMPLE_ORDER.products, locale), commission: formatMoney(example.commission, locale) })}</p>
                <p>
                  {t(`${M}.example.changeMind`, {
                    total: formatMoney(EXAMPLE_ORDER.products + EXAMPLE_ORDER.delivery, locale),
                    refund: formatMoney(example.changeMindRefund, locale),
                    delivery: formatMoney(EXAMPLE_ORDER.delivery, locale),
                    returnShipping: formatMoney(EXAMPLE_ORDER.returnShipping, locale),
                  })}
                </p>
              </>
            ) : (
              <p className="text-fg-secondary">{t(`${M}.example.invalid`)}</p>
            )}
          </div>
        </Card>
      </section>

      {canManage ? (
        <Card pad="sm" className="flex flex-col gap-sm">
          <LabeledField label={t(`${M}.reason`)} htmlFor={`${id}-reason`}>
            <Input
              id={`${id}-reason`}
              dir="auto"
              maxLength={500}
              autoComplete="off"
              value={reason}
              aria-describedby={`${id}-reason-hint`}
              onChange={(e) => setReason(e.target.value)}
            />
          </LabeledField>
          <p id={`${id}-reason-hint`} className="text-label text-fg-muted">{t(`${M}.reasonHint`)}</p>
          {error ? <InlineError>{error}</InlineError> : null}
          <Button type="submit" className="self-start" disabled={pending || !changed || reason.trim().length < 3} aria-busy={pending}>
            {t(pending ? `${M}.saving` : `${M}.save`)}
          </Button>
        </Card>
      ) : null}
    </form>
  );
}
