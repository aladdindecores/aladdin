import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/provider";

const self = vi.fn();
const price = vi.fn();
const refresh = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-delivery-prices", () => ({
  reviewSelfDeliveryAction: (...a: unknown[]) => self(...a),
  reviewZonePriceAction: (...a: unknown[]) => price(...a),
}));
vi.mock("@/components/ui/toast", () => ({ showToast: (...a: unknown[]) => toast(...a) }));

import { ShowroomDelivery } from "./showroom-delivery";
import { waitingCount, type Showroom, type ShowroomPrice } from "./showroom-delivery-model";

const cell = (patch: Partial<ShowroomPrice> = {}): ShowroomPrice => ({
  zone: "z1", size: "light", speed: "normal", live_egp: 60, pending_egp: null, reference_egp: 60, percent: 0, status: "fine", change_requested: false, request_note: null, revision: 1, ...patch,
});
const shop = (patch: Partial<Showroom>): Showroom => ({
  organization_id: "a", name: "Noor", effective: "self", request: "approved", review_note: null, phone: null, email: null, email_confirmed: false, prices: [], ...patch,
});
const ROWS: Showroom[] = [
  shop({ organization_id: "a", name: "Noor", phone: "+201000000001", prices: [cell({ live_egp: 65, pending_egp: 130, percent: 116.7, status: "waiting", revision: 3 }), cell({ size: "heavy", live_egp: 760, reference_egp: 600, percent: 26.7, status: "high" })] }),
  shop({ organization_id: "b", name: "Decor Delta", request: "asked", effective: "aladdin", email: "delta@example.test", prices: [cell({ zone: "z2", live_egp: 85, reference_egp: 90, percent: -5.6 })] }),
  shop({ organization_id: "c", name: "Style", request: "refused", effective: "aladdin", review_note: "Orders arrived late", prices: [cell({ live_egp: 90, percent: 50, status: "accepted" }), cell({ size: "medium", live_egp: 290, reference_egp: 200, percent: 45, status: "high", change_requested: true, request_note: "closer to 200" })] }),
];

beforeEach(() => {
  vi.clearAllMocks();
  self.mockResolvedValue({ ok: true, code: "marketplaceDelivery.showrooms.done.approved" });
  price.mockResolvedValue({ ok: true, code: "marketplaceDelivery.showrooms.done.price" });
});

const view = (canReview = true, rows = ROWS) =>
  render(
    <I18nProvider locale="en" dir="ltr">
      <ShowroomDelivery showrooms={rows} canReview={canReview} />
    </I18nProvider>,
  );
const prices = () => within(screen.getByTestId("showroom-prices")).getAllByRole("listitem");
const requests = () => within(screen.getByTestId("showroom-requests")).getAllByRole("listitem");

describe("ShowroomDelivery", () => {
  it("puts what waits first and compares each price with ours", () => {
    view();
    expect(prices().map((li) => within(li).getByRole("heading").textContent)).toEqual(["Noor", "Noor", "Style", "Style", "Decor Delta"]);
    const first = prices()[0]!.textContent!.replace(/\u00a0/g, " ");
    expect(first).toContain("Cairo and Giza, Light");
    expect(first).toContain("EGP 130.00");
    expect(first).toContain("EGP 65.00 works now");
    expect(first).toContain("Ours EGP 60.00");
    expect(first).toContain("116.7% higher");
    expect(prices()[4]!.textContent).toContain("5.6% lower");
  });

  it("filters by status, zone and showroom", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: /^Change asked/ }));
    expect(prices()).toHaveLength(1);
    expect(prices()[0]!.textContent).toContain("Your note: closer to 200");
    fireEvent.click(screen.getByRole("button", { name: /^All/ }));
    fireEvent.change(screen.getByLabelText("Zone"), { target: { value: "z2" } });
    expect(prices()).toHaveLength(1);
    fireEvent.change(screen.getByLabelText("Showroom"), { target: { value: "a" } });
    expect(screen.getByText("No prices match this choice.")).toBeTruthy();
  });

  it("approves the price it shows, at its revision", async () => {
    view();
    fireEvent.click(within(prices()[0]!).getByRole("button", { name: /^Approve/ }));
    await waitFor(() => expect(price).toHaveBeenCalledWith({ organizationId: "a", zone: "z1", size: "light", speed: "normal", revision: 3 }, "approve", ""));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith("Price approved.");
    // only a waiting price has something to approve
    expect(within(prices()[1]!).queryByRole("button", { name: /^Approve/ })).toBeNull();
  });

  it("asks for a change with a note, and keeps the dialog open when it is refused", async () => {
    price.mockResolvedValue({ ok: false, code: "marketplaceDelivery.errors.staleReview" });
    view();
    fireEvent.click(within(prices()[1]!).getByRole("button", { name: "Ask for a change" }));
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "closer to 600" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(price).toHaveBeenCalledWith(expect.objectContaining({ size: "heavy", revision: 1 }), "ask_change", "closer to 600"));
    expect(await screen.findByText(/changed since you opened the page/)).toBeTruthy();
  });

  it("offers each showroom only the decisions that change something", () => {
    view();
    const names = (index: number) => within(requests()[index]!).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(requests()[0]!.textContent).toContain("Decor Delta");
    expect(names(0)).toEqual(["Approve Decor Delta", "Refuse"]);
    expect(names(1)).toEqual(["Stop"]);
    expect(names(2)).toEqual(["Approve Style"]);
    expect(requests()[2]!.textContent).toContain("Orders arrived late");
  });

  it("contacts the showroom by its phone, else its e-mail, else not at all", () => {
    view();
    expect(within(prices()[0]!).getByRole("link", { name: "Call the showroom" }).getAttribute("href")).toBe("tel:+201000000001");
    expect(within(prices()[4]!).getByRole("link", { name: "Email the showroom" }).getAttribute("href")).toBe("mailto:delta@example.test");
    expect(within(prices()[2]!).queryByRole("link")).toBeNull();
  });

  it("says when the e-mail was never confirmed, and only then", () => {
    view();
    expect(within(prices()[4]!).getByText("E-mail not confirmed")).toBeTruthy();
    expect(screen.getAllByText("E-mail not confirmed")).toHaveLength(1);
    cleanup();
    view(true, [{ ...ROWS[1]!, email_confirmed: true }]);
    expect(screen.queryByText("E-mail not confirmed")).toBeNull();
  });

  it("decides nothing without the review permission", () => {
    view(false);
    expect(screen.queryByRole("button", { name: /^(Approve|Refuse|Stop|Ask)/ })).toBeNull();
    expect(prices()).toHaveLength(5);
  });

  it("says so when there is nothing", () => {
    view(true, []);
    expect(screen.getByText("No requests now.")).toBeTruthy();
    expect(screen.getByText("No showroom has entered its prices yet.")).toBeTruthy();
  });

  it("counts what waits for a decision", () => {
    expect(waitingCount(ROWS)).toBe(2);
    // a price the admin already asked to change waits for the showroom
    expect(waitingCount([shop({ prices: [cell({ pending_egp: 130, status: "waiting", change_requested: true })] })])).toBe(0);
  });
});
