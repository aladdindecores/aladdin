"use client";

import { useId } from "react";
import { Input, LabeledField } from "@/components/ui/controls";
import { cleanCode, CODE_LENGTH } from "./order-model";

/** The four digits the buyer reads out. Arabic digits are accepted and shown as Latin ones. */
export function CodeField({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (code: string) => void }) {
  const id = useId();
  return (
    <LabeledField label={label} htmlFor={id} hint={hint}>
      <Input
        id={id}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        maxLength={CODE_LENGTH}
        value={value}
        onChange={(e) => onChange(cleanCode(e.target.value))}
        className="max-w-48 text-center text-title font-semibold tracking-widest"
      />
    </LabeledField>
  );
}
