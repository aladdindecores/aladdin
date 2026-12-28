"use client";

import { useId } from "react";
import { LabeledField, Select } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { SIZES, type Size } from "@/lib/marketplace/delivery-prices";
import { NamedRow, NumberField, useDeliveryForm } from "./delivery-form-parts";
import { SettingsSection } from "./settings-parts";

const M = "marketplaceDelivery";

/** The size of each product type, and the quantity that raises it. */
export function DeliverySizes() {
  const { t } = useI18n();
  const { draft, types, canManage, edit } = useDeliveryForm();
  const id = useId();
  return (
    <SettingsSection title={t(`${M}.types.title`)} note={t(`${M}.types.note`)}>
      <p className="text-label text-fg-muted">{t(`${M}.types.raiseHint`)}</p>
      {types.map(({ key, name }) => {
        const type = draft.types[key];
        return type ? (
          <NamedRow key={key} name={name}>
            <div className="grid grid-cols-2 gap-sm">
              <LabeledField label={t(`${M}.types.size`)} htmlFor={`${id}-${key}`}>
                <Select id={`${id}-${key}`} value={type.size} disabled={!canManage} onChange={(e) => edit((d) => { d.types[key]!.size = e.target.value as Size; })}>
                  {SIZES.map((size) => <option key={size} value={size}>{t(`${M}.sizes.${size}`)}</option>)}
                </Select>
              </LabeledField>
              <NumberField path={`types.${key}.raise_at`} label={t(`${M}.types.raise`)} value={type.raise_at} onChange={(value) => edit((d) => { d.types[key]!.raise_at = value; })} />
            </div>
          </NamedRow>
        ) : null;
      })}
    </SettingsSection>
  );
}
