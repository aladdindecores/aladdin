"use client";

import { createContext, useContext, useId, type ReactNode } from "react";
import { Input, LabeledField } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { SIZES, type DeliveryDraft, type DeliveryError, type DeliveryPrices, type PriceRow } from "@/lib/marketplace/delivery-prices";
import type { TypeName } from "./delivery-text";

const M = "marketplaceDelivery";

type DeliveryForm = {
  draft: DeliveryDraft;
  /** The readable document, or null while something is wrong. */
  prices: DeliveryPrices | null;
  errors: Record<string, DeliveryError>;
  types: TypeName[];
  canManage: boolean;
  today: string;
  edit: (change: (draft: DeliveryDraft) => void) => void;
};
const Context = createContext<DeliveryForm | null>(null);
export const DeliveryFormProvider = Context.Provider;
export function useDeliveryForm(): DeliveryForm {
  const form = useContext(Context);
  if (!form) throw new Error("useDeliveryForm needs DeliveryFormProvider");
  return form;
}

/** The highest and lowest number a field takes, for its message. The schema is what refuses. */
function range(path: string): { min: number; max: number } {
  if (path === "platform_offer.min_egp") return { min: 1, max: 1_000_000 };
  if (path === "platform_offer.max_showrooms") return { min: 1, max: 20 };
  if (/\.days\.\d$/.test(path)) return { min: 0, max: 30 };
  if (path.endsWith("_percent")) return { min: 0, max: 500 };
  return { min: 0, max: path.endsWith("raise_at") ? 9999 : 20000 };
}

function useErrorText() {
  const { t } = useI18n();
  const { errors } = useDeliveryForm();
  return (path: string): string | null => {
    const error = errors[path];
    if (!error) return null;
    if (error === "required") return t(`${M}.fieldErrors.${path.endsWith("zones") ? "requiredZones" : "requiredDay"}`);
    return t(`${M}.fieldErrors.${error}`, error === "number" ? range(path) : undefined);
  };
}

export function FieldError({ path, id }: { path: string; id: string }) {
  const text = useErrorText()(path);
  return text ? <p id={id} role="alert" className="text-label text-danger">{text}</p> : null;
}

/** One typed number with its label; the message sits under it, or in `errorId` when a row shows it. */
export function NumberField({ path, label, value, onChange, errorId, hint }: { path: string; label: string; value: string; onChange: (value: string) => void; errorId?: string; hint?: string }) {
  const id = useId();
  const { errors, canManage } = useDeliveryForm();
  const invalid = path in errors;
  const described = [invalid ? (errorId ?? `${id}-error`) : "", hint ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <LabeledField label={label} htmlFor={id}>
        <Input id={id} inputMode="numeric" autoComplete="off" maxLength={9} value={value} disabled={!canManage} aria-invalid={invalid} aria-describedby={described} onChange={(e) => onChange(e.target.value)} />
      </LabeledField>
      {hint ? <p id={`${id}-hint`} className="text-label text-fg-muted">{hint}</p> : null}
      {errorId ? null : <FieldError path={path} id={`${id}-error`} />}
    </div>
  );
}

/** The three sizes of a row (normal or fast), with the arrival days when asked, and one line for what is wrong. */
export function PriceFields({ path, row, speed, days, onEdit }: { path: string; row: PriceRow<string>; speed: 0 | 1; days?: boolean; onEdit: (change: (row: PriceRow<string>) => void) => void }) {
  const { t } = useI18n();
  const id = useId();
  const errorText = useErrorText();
  const paths = [...SIZES.map((size) => `${path}.${size}.${speed}`), ...(days ? [`${path}.days.0`, `${path}.days.1`] : [])];
  const messages = [...new Set(paths.map(errorText).filter((text) => text !== null))];
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className={days ? "grid grid-cols-6 items-end gap-sm md:grid-cols-5" : "grid grid-cols-3 items-end gap-sm"}>
        {SIZES.map((size) => (
          <div key={size} className={days ? "col-span-2 md:col-span-1" : undefined}>
            <NumberField path={`${path}.${size}.${speed}`} label={t(`${M}.sizes.${size}`)} value={row[size][speed]} errorId={`${id}-error`} onChange={(value) => onEdit((r) => { r[size][speed] = value; })} />
          </div>
        ))}
        {days
          ? ([0, 1] as const).map((end) => (
              <div key={end} className="col-span-3 md:col-span-1">
                <NumberField path={`${path}.days.${end}`} label={t(`${M}.prices.${end === 0 ? "daysFrom" : "daysTo"}`)} value={row.days[end]} errorId={`${id}-error`} onChange={(value) => onEdit((r) => { r.days[end] = value; })} />
              </div>
            ))
          : null}
      </div>
      {messages.length ? <p id={`${id}-error`} role="alert" className="text-label text-danger">{messages.join(" ")}</p> : null}
    </div>
  );
}

/** A named row: the name beside its fields on a wide screen, above them on a phone. */
export function NamedRow({ name, note, action, children }: { name: string; note?: string; action?: ReactNode; children?: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="grid min-w-0 gap-sm border-t pt-md first:border-t-0 first:pt-0 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-lg">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-sm lg:flex-col lg:items-start lg:justify-start lg:gap-1">
        <div className="min-w-0">
          <h3 id={id} className="break-words text-body font-medium text-fg">{name}</h3>
          {note ? <p className="text-label text-fg-secondary">{note}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
