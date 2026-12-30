import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithI18n } from "@/test/render";
import type { QuotationItemRow, QuotationRow } from "@/server/queries/commerce";

const actions = vi.hoisted(() => ({ save: vi.fn(), withdraw: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/showroom/quotations/q", useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/server/actions/commerce-forms", () => ({ saveQuotationDraftAction: actions.save, decideQuotationAction: vi.fn(), withdrawQuotationAction: actions.withdraw }));
vi.mock("@/server/actions/execution-forms", () => ({ createOrderAction: vi.fn() }));
vi.mock("@/features/chat/open-conversation-button", () => ({ OpenConversationButton: () => null }));

import { QuotationDetail } from "./quotation-detail";
import { cairoToday, isQuotationExpired } from "./constants";

const TODAY = "2026-12-29";
const item = { id: "a", product_name: "Panel", unit: "square_meter", quantity: 25, unit_price: 480, line_total: 12000 } as unknown as QuotationItemRow;
const NO_TERMS = {
  subtotal: 12000, discount_type: null, discount_value: 0, discount_amount: 0, transport_amount: null, tax_mode: null, tax_rate: null,
  tax_on_transport: false, tax_amount: 0, payment_terms: null, payment_advance_percent: null, payment_credit_days: null, payment_note: null,
};
const mount = (q: Partial<QuotationRow>, seat: "supplier" | "requester") =>
  renderWithI18n(
    <QuotationDetail
      quotation={{ id: "q", status: "draft", version: 4, total: 12000, note: null, validity_date: null, submitted_at: null, ...NO_TERMS, ...q } as unknown as QuotationRow}
      items={[item]}
      supplierName="S" requesterName="R" rfqTitle="T" rfqId="r"
      role={{ isSupplier: seat === "supplier", canRespond: true, isRequester: seat === "requester", canDecide: true, canCreateOrder: true }}
      orderId={null}
      today={TODAY}
      locale="en"
    />,
    "en",
  );

beforeEach(() => actions.save.mockReset().mockResolvedValue({ ok: false, code: "commerce.errors.validityPassed" }));

describe("pricing a draft quotation", () => {
  it("sends the edited price without a separate save, and shows its total while typing", async () => {
    mount({}, "supplier");
    const price = screen.getByLabelText("Unit price for Panel") as HTMLInputElement;
    fireEvent.change(price, { target: { value: "450" } });
    expect(screen.getAllByText(/11,250\.00/)).toHaveLength(2); // the line and the total
    fireEvent.click(screen.getByRole("button", { name: "Submit to requester" }));
    await waitFor(() => expect(actions.save).toHaveBeenCalledTimes(1));
    const fd = actions.save.mock.calls[0]?.[1] as FormData;
    expect([fd.get("intent"), fd.get("price_a"), fd.get("expectedVersion")]).toEqual(["send", "450", "4"]);
    // A refused send keeps what was typed.
    expect(await screen.findByText(/validity date has passed/i)).toBeTruthy();
    expect(price.value).toBe("450");
  });

  it("does not send when Save is pressed", async () => {
    mount({}, "supplier");
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    await waitFor(() => expect(actions.save).toHaveBeenCalledTimes(1));
    expect((actions.save.mock.calls[0]?.[1] as FormData).get("intent")).toBeNull();
  });
});

describe("commercial terms", () => {
  const input = (id: string) => document.getElementById(id) as HTMLInputElement;
  const choose = (name: string, value: string) =>
    fireEvent.change(document.querySelector(`select[name="${name}"]`) as HTMLSelectElement, { target: { value } });

  it("shows the total with the terms while typing, and sends them", async () => {
    mount({}, "supplier");
    choose("discountType", "percent");
    fireEvent.change(input("discountValue"), { target: { value: "5" } });
    fireEvent.change(input("transportAmount"), { target: { value: "1000" } });
    choose("taxMode", "added");
    expect(input("taxRate").value).toBe("14");
    fireEvent.click(input("taxOnTransport"));
    // 12,000 - 600 + 1,000 = 12,400; 14% = 1,736.
    expect(screen.getByText(/14,136\.00/)).toBeTruthy();
    choose("paymentTerms", "credit");
    fireEvent.change(input("paymentCreditDays"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit to requester" }));
    await waitFor(() => expect(actions.save).toHaveBeenCalledTimes(1));
    const fd = actions.save.mock.calls[0]?.[1] as FormData;
    expect(["discountType", "discountValue", "transportAmount", "taxMode", "taxRate", "taxOnTransport", "paymentTerms", "paymentCreditDays"].map((k) => fd.get(k)))
      .toEqual(["percent", "5", "1000", "added", "14", "on", "credit", "30"]);
  });

  it("shows the buyer each step and the terms in words", () => {
    mount({
      status: "submitted", discount_type: "percent", discount_value: 5, discount_amount: 600, transport_amount: 1000,
      tax_mode: "added", tax_rate: 14, tax_on_transport: true, tax_amount: 1736, total: 14136,
      payment_terms: "advance_balance", payment_advance_percent: 30, payment_note: "Balance by cheque",
    }, "requester");
    for (const text of ["Discount (5%)", "VAT (14%)", /14,136\.00/, "14% added on goods and transport", "Included in the total", "30% in advance, balance on delivery", "Balance by cheque"])
      expect(screen.getByText(text)).toBeTruthy();
  });

  it("says what the supplier left open, and adds no rows for it", () => {
    mount({ status: "submitted" }, "requester");
    expect(screen.getAllByText("Not stated")).toHaveLength(3);
    expect(screen.queryByText("Goods")).toBeNull();
  });
});

describe("withdrawing a quotation", () => {
  it("asks first, then withdraws the version on the screen", async () => {
    actions.withdraw.mockReset().mockResolvedValue({ ok: false, code: "commerce.errors.notWithdrawable" });
    mount({ status: "submitted" }, "supplier");
    fireEvent.click(screen.getByRole("button", { name: "Withdraw quotation" }));
    expect(actions.withdraw).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Withdraw quotation" }));
    await waitFor(() => expect(actions.withdraw).toHaveBeenCalledTimes(1));
    const fd = actions.withdraw.mock.calls[0]?.[1] as FormData;
    expect([fd.get("quotationId"), fd.get("expectedVersion")]).toEqual(["q", "4"]);
    expect(await screen.findByText(/can no longer be withdrawn/i)).toBeTruthy();
  });

  it("is offered to the supplier only, and only while the buyer has not decided", () => {
    for (const [status, seat] of [["submitted", "requester"], ["draft", "supplier"], ["accepted", "supplier"], ["withdrawn", "supplier"]] as const) {
      const { unmount } = mount({ status }, seat);
      expect(screen.queryByRole("button", { name: "Withdraw quotation" }), `${status} ${seat}`).toBeNull();
      unmount();
    }
  });
});

describe("deciding a quotation", () => {
  it("offers only rejection once the quotation has expired", () => {
    mount({ status: "submitted", validity_date: "2026-12-28" }, "requester");
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(screen.getByRole("button", { name: "Reject" })).toBeTruthy();
  });

  it("can be accepted through its last valid day", () => {
    mount({ status: "submitted", validity_date: TODAY }, "requester");
    expect(screen.getByRole("button", { name: "Accept" })).toBeTruthy();
  });

  it("reads the day in Egypt, and never marks a decided or open-ended quotation expired", () => {
    expect(cairoToday(new Date("2026-12-28T22:30:00Z"))).toBe(TODAY);
    expect(isQuotationExpired({ status: "accepted", validity_date: "2026-01-01" }, TODAY)).toBe(false);
    expect(isQuotationExpired({ status: "submitted", validity_date: null }, TODAY)).toBe(false);
  });
});
