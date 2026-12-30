import { expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import type { QuotationItemRow, QuotationRow } from "@/server/queries/commerce";

vi.mock("next/navigation", () => ({ usePathname: () => "/showroom/quotations/q/print" }));

import { QuotationPrint } from "./quotation-print";

const quotation = {
  id: "7c2bace4-3797-4921-82ee-6763e15404e3", status: "submitted", submitted_at: "2026-12-29T10:00:00Z", validity_date: "2026-12-29", note: "Colours as sample",
  subtotal: 12000, discount_type: "percent", discount_value: 5, discount_amount: 600, transport_amount: 1000, tax_mode: "added", tax_rate: 14,
  tax_on_transport: true, tax_amount: 1736, total: 14136, payment_terms: "credit", payment_credit_days: 30, payment_advance_percent: null, payment_note: null,
} as unknown as QuotationRow;
const item = { id: "a", product_name: "Panel", unit: "square_meter", quantity: 25, unit_price: 480, line_total: 12000 } as unknown as QuotationItemRow;
const mount = (locale: "en" | "ar") =>
  renderWithI18n(
    <QuotationPrint quotation={quotation} items={[item]} supplierName="Nile" requesterName="Delta" rfqTitle="Villa" today="2026-12-30" locale={locale} />,
    locale,
  );

it("puts the whole offer on the sheet, and only the offer", () => {
  mount("en");
  const sheet = document.querySelector("[data-print-sheet]") as HTMLElement;
  for (const text of ["Q-7C2BACE4", "Expired", "Nile", "Delta", "Villa", "Panel", "Discount (5%)", "VAT (14%)", "14,136.00", "Credit, 30 days", "Colours as sample", "not a tax invoice"])
    expect(sheet.textContent).toContain(text);
  expect(sheet.querySelector("button, a")).toBeNull();
  expect(sheet.closest("[data-light-surface]")).not.toBeNull();
});

it("prints from the button", () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
  mount("ar");
  fireEvent.click(screen.getByRole("button", { name: "طباعة أو حفظ PDF" }));
  expect(print).toHaveBeenCalledTimes(1);
});
