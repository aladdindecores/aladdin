import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import type { ReceiptItem, ReceiptTab } from "./receipts-model";

const review = vi.fn();
const refund = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-receipts", () => ({
  reviewReceiptAction: (...a: unknown[]) => review(...a),
  refundOrderAction: (...a: unknown[]) => refund(...a),
}));

import { ReceiptsReview } from "./receipts-review";

const item = (over: Partial<ReceiptItem> = {}): ReceiptItem => ({
  order_id: "o1", order_number: "MP-000123", buyer_name: "منى", seller_name: "معرض النور", payment_method: "instapay_deposit", amount_egp: 720,
  total_egp: 3600, placed_at: "2026-12-29T08:00:00Z", cancelled_at: null, confirmed: false, instapay_address: "aladdin@instapay", resubmit_due_at: null,
  receipt: { id: "p1", object_key: "k1", at: "2026-12-29T08:01:00Z" }, ...over,
});
const view = (tab: ReceiptTab, items: ReceiptItem[], locale: "ar" | "en" = "en", counts: Record<ReceiptTab, number | null> = { review: 1, waiting: 0, refunds: 2 }) =>
  renderWithI18n(<ReceiptsReview list={{ counts, total: items.length, items }} tab={tab} images={{ k1: "/api/media/k1" }} />, locale);
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

beforeEach(() => {
  vi.clearAllMocks();
  review.mockResolvedValue({ ok: true });
  refund.mockResolvedValue({ ok: true });
});

describe("ReceiptsReview", () => {
  it("confirms the money only after a second yes", async () => {
    view("review", [item()]);
    expect(screen.getByRole("img", { name: "Transfer receipt of order MP-000123" })).toHaveAttribute("src", "/api/media/k1");
    press("Money arrived");
    expect(review).not.toHaveBeenCalled();
    expect(screen.getByText(/Did the whole .*720.* reach Aladdin's account/)).toBeInTheDocument();
    press("Yes, confirm");
    await waitFor(() => expect(review).toHaveBeenCalledWith("o1", "p1", true));
    expect(await screen.findByText("MP-000123: Confirmed. The showroom was told.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("asks the buyer for a new receipt when the money did not arrive, and shows a refusal", async () => {
    review.mockResolvedValue({ ok: false, code: "proof_not_reviewable" });
    view("review", [item()], "ar");
    press("لم يصل");
    press("نعم، تأكيد");
    await waitFor(() => expect(review).toHaveBeenCalledWith("o1", "p1", false));
    expect(await screen.findByText(/حدّث الصفحة وراجع مرة أخرى/)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("offers only 'arrived' while a new receipt is awaited", () => {
    view("waiting", [item({ resubmit_due_at: "2026-12-31T08:00:00Z" })]);
    expect(screen.getByRole("button", { name: "Money arrived" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Did not arrive" })).toBeNull();
  });

  it("sends money back only with a transfer number", async () => {
    view("refunds", [item({ cancelled_at: "2026-12-29T09:00:00Z", confirmed: true })]);
    const send = screen.getByRole("button", { name: "I sent the money to the buyer" });
    expect(send).toBeDisabled();
    // the money is known to have arrived, so "nothing came" is no answer
    expect(screen.queryByRole("button", { name: "No money came from the buyer" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Refund transaction number"), { target: { value: "IPN-77" } });
    fireEvent.click(send);
    await waitFor(() => expect(refund).toHaveBeenCalledWith("o1", "IPN-77"));
  });

  it("can close a cancelled order whose money never came", async () => {
    view("refunds", [item({ cancelled_at: "2026-12-29T09:00:00Z" })]);
    press("No money came from the buyer");
    press("Yes, confirm");
    await waitFor(() => expect(refund).toHaveBeenCalledWith("o1", null));
  });

  it("hides the tabs the admin may not open", () => {
    view("review", [], "ar", { review: 0, waiting: 0, refunds: null });
    expect(screen.getByText("لا توجد إيصالات تنتظر المراجعة")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /مبالغ ترجع للزبائن/ })).toBeNull();
  });
});
