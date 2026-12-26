"use client";

import { useId, type ReactNode } from "react";
import { ChoiceCard } from "@/components/ui/choice-card";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { Card, InlineError, SectionTitle } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import { formatAdminDateTime } from "@/lib/ui/format";

/** The parts shared by the versioned Marketplace settings pages (payments, delivery prices). */
export function SettingsSection({ title, note, className, children }: { title: string; note?: string; className?: string; children: ReactNode }) {
  return (
    <Card className={cn("flex flex-col gap-md", className)}>
      <div className="flex flex-col gap-0.5">
        <h2 className="text-title text-fg">{title}</h2>
        {note ? <p className="text-body text-fg-secondary">{note}</p> : null}
      </div>
      {children}
    </Card>
  );
}

export function SettingsChoice<T extends string | boolean>({
  legend, options, value, disabled, onSelect,
}: {
  legend: string;
  options: { value: T; title: string; hint?: string }[];
  value: T;
  disabled: boolean;
  onSelect: (value: T) => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="mb-1.5 text-label font-medium text-fg-secondary">{legend}</legend>
      <div className="grid gap-sm sm:grid-cols-2">
        {options.map((option) => (
          <ChoiceCard
            key={String(option.value)}
            selected={value === option.value}
            disabled={disabled}
            badge={disabled && value === option.value ? t("onboarding.accountType.selected") : undefined}
            title={option.title}
            description={option.hint}
            onSelect={() => onSelect(option.value)}
          />
        ))}
      </div>
    </fieldset>
  );
}

/** Why, and Save: enabled only for a real change with a reason. */
export function SettingsSave({
  reason, onReason, hint, error, extra, pending, ready, label,
}: {
  reason: string;
  onReason: (value: string) => void;
  hint: string;
  error: string | null;
  extra?: ReactNode;
  pending: boolean;
  ready: boolean;
  label: string;
}) {
  const { t } = useI18n();
  const id = useId();
  return (
    <Card pad="sm" className="flex flex-col gap-sm">
      <LabeledField label={t("marketplacePayments.reason")} htmlFor={id}>
        <Input id={id} dir="auto" maxLength={500} autoComplete="off" value={reason} aria-describedby={`${id}-hint`} onChange={(e) => onReason(e.target.value)} />
      </LabeledField>
      <p id={`${id}-hint`} className="text-label text-fg-muted">{hint}</p>
      {error ? <InlineError>{error}</InlineError> : null}
      {extra}
      <Button type="submit" className="self-start" disabled={pending || !ready || reason.trim().length < 3} aria-busy={pending}>
        {pending ? t("marketplacePayments.saving") : label}
      </Button>
    </Card>
  );
}

export type SettingsVersion = { version: number; at: string; actorName: string | null; reason: string; lines: string[] };

/** Every saved version: what changed, why, who and when. */
export function SettingsHistory({ items, testId }: { items: SettingsVersion[]; testId: string }) {
  const { t, locale } = useI18n();
  return (
    <section className="flex flex-col gap-sm" data-testid={testId}>
      <SectionTitle>{t("marketplacePayments.history.title")}</SectionTitle>
      <Card pad="sm">
        <ul className="flex flex-col divide-y">
          {items.map((item) => (
            <li key={item.version} className="flex flex-col gap-1 py-sm first:pt-0 last:pb-0">
              {item.version === 1 ? <p className="text-body font-medium text-fg">{t("marketplacePayments.history.first")}</p> : null}
              {item.lines.map((line) => (
                <p key={line} className="break-words text-body font-medium text-fg">{line}</p>
              ))}
              <p dir="auto" className="break-words text-start text-body text-fg-secondary">
                {item.version === 1 ? t("marketplacePayments.history.firstReason") : item.reason}
              </p>
              <p className="text-label text-fg-muted">
                {item.version === 1 ? null : <>{t("marketplacePayments.history.by", { who: item.actorName ?? t("marketplacePayments.history.unknown") })} </>}
                {/* Isolated: an Arabic name in an English line must not pull the date's digits around. */}
                <bdi><time dateTime={item.at}>{formatAdminDateTime(item.at, locale)}</time></bdi>
              </p>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}
