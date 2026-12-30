import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), pay: vi.fn(), review: vi.fn(), save: vi.fn(), request: vi.fn(), confirm: vi.fn(), upload: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/storage/browser-upload", () => ({ uploadWithGrant: mocks.upload }));
vi.mock("@/server/actions/marketplace-accounts", () => ({
  payShowroomAction: mocks.pay, reviewDebtReceiptAction: mocks.review, savePayoutAccountAction: mocks.save, requestDebtReceiptUploadAction: mocks.request, confirmDebtReceiptAction: mocks.confirm,
}));

import { AccountsReview } from "@/features/admin/marketplace/accounts-review";
import { renderWithI18n } from "@/test/render";
import { list, ORG, owing, receipt, seller, settlement, showroom } from "./account-fixtures";
import { ShowroomAccountView } from "./showroom-account";

const show = (ui: React.ReactElement, locale: "ar" | "en" = "en") => renderWithI18n(ui, locale);
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  for (const m of [mocks.pay, mocks.review, mocks.save, mocks.confirm]) m.mockResolvedValue({ ok: true });
  mocks.request.mockResolvedValue({ ok: true, proofId: "p", objectKey: "k", grant: {} });
});

describe("the admin's page", () => {
  it("pays the shown amount with its reference; pressing again after a lost answer is the same payout", async () => {
    show(<AccountsReview list={list([showroom()])} tab="pay" images={{}} />);
    expect(button("I transferred it")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Transfer reference"), { target: { value: "IP-1" } });
    mocks.pay.mockResolvedValueOnce({ ok: false, code: "unexpected" });
    fireEvent.click(button("I transferred it"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
    await waitFor(() => expect(button("I transferred it")).toBeEnabled());
    fireEvent.click(button("I transferred it"));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled());
    const [first, second] = mocks.pay.mock.calls;
    expect(first!.slice(0, 3)).toEqual([ORG, 9310, "IP-1"]);
    expect(second![3]).toBe(first![3]);
  });
  it("waits for the showroom's account, and closes equal sums without a transfer", async () => {
    const { unmount } = show(<AccountsReview list={list([showroom({ payout_account: null })])} tab="pay" images={{}} />);
    expect(screen.queryByRole("button", { name: "I transferred it" })).toBeNull();
    expect(screen.getByText(/has not written its InstaPay account/)).toBeInTheDocument();
    unmount();
    show(<AccountsReview list={list([showroom({}, { ready_egp: 490, owed_egp: 490, deducted_egp: 490, payout_egp: 0 })])} tab="pay" images={{}} />);
    fireEvent.click(button("Close without a transfer"));
    await waitFor(() => expect(mocks.pay).toHaveBeenCalledWith(ORG, 0, "", expect.any(String)));
  });
  it("offers nothing before the payday", () => {
    show(<AccountsReview list={list([showroom({}, { ready_egp: 0, payout_egp: 0, waiting_egp: 9310, next_pay_on: "2027-01-14" })])} tab="pay" images={{}} />);
    expect(screen.getByText("Nothing is due today")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });
  it.each([["Money arrived", true], ["Did not arrive", false]])("asks before answering %s", async (name, received) => {
    show(<AccountsReview list={list([owing({ pending: receipt, orders: [] }, { debt_egp: 0, pending_egp: 490 })])} tab="owed" images={{ [receipt.receipt_key!]: "https://img.test/r" }} />);
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://img.test/r");
    fireEvent.click(button(name));
    expect(mocks.review).not.toHaveBeenCalled();
    fireEvent.click(button("Yes, confirm"));
    await waitFor(() => expect(mocks.review).toHaveBeenCalledWith(receipt.id, received));
  });
  it("lists settled transfers, and says when a tab is empty", () => {
    show(<AccountsReview list={list([], { settlements: [settlement({ seller_name: "Al Noor" })], total: 41 })} tab="done" images={{}} page={2} />);
    expect(screen.getByText("IP-884512")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/admin/marketplace/accounts?tab=done&page=3");
  });
});

describe("the showroom's page", () => {
  const upload = (type = "image/png") => fireEvent.change(screen.getByTestId("receipt-file"), { target: { files: [new File(["x"], "r", { type })] } });

  it("sends a receipt for the amount it was asked for", async () => {
    show(<ShowroomAccountView account={seller(owing())} />);
    expect(screen.getByText("aladdin@instapay")).toBeInTheDocument();
    upload();
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledWith("p", "k", 490));
    expect(await screen.findByText(/We received the receipt/)).toBeInTheDocument();
  });
  it("refuses another kind of file, and says when the amount changed", async () => {
    show(<ShowroomAccountView account={seller(owing())} />);
    upload("application/pdf");
    expect(await screen.findByRole("alert")).toHaveTextContent("JPG, PNG or WebP");
    expect(mocks.request).not.toHaveBeenCalled();
    mocks.confirm.mockResolvedValue({ ok: false, code: "amount_changed" });
    upload();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("The amount changed"));
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
  it("asks for no second receipt while one is checked", () => {
    show(<ShowroomAccountView account={seller(owing({ pending: receipt }, { debt_egp: 100, pending_egp: 490 }))} />);
    expect(screen.queryByTestId("receipt-file")).toBeNull();
    expect(screen.getByText(/checking your receipt/)).toBeInTheDocument();
  });
  it("says what stopped", () => {
    show(<ShowroomAccountView account={seller(owing({}, { breach: "late" }))} />, "ar");
    expect(screen.getByText("الدفع كاش متوقف عندك حتى يصل المبلغ.")).toBeInTheDocument();
  });
  it("asks the owner for a payout account and checks it; another member only reads", async () => {
    const { unmount } = show(<ShowroomAccountView account={seller(showroom({ payout_account: null }))} />);
    fireEvent.click(button("Save the account"));
    expect(screen.getByRole("alert")).toHaveTextContent("InstaPay address");
    fireEvent.change(screen.getByLabelText("InstaPay address"), { target: { value: "me@instapay" } });
    fireEvent.change(screen.getByLabelText("Account holder"), { target: { value: "Me Too" } });
    fireEvent.click(button("Save the account"));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(ORG, "me@instapay", "Me Too"));
    unmount();
    show(<ShowroomAccountView account={seller(owing(), { can_edit: false })} />);
    expect(screen.queryByTestId("receipt-file")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
