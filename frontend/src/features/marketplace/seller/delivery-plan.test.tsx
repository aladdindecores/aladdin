import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import { DELIVERY_PRICES_START as START, SIZES, ZONES } from "@/lib/marketplace/delivery-prices";

const ask = vi.fn();
const mode = vi.fn();
const savePrices = vi.fn();
const saveTerms = vi.fn();
vi.mock("@/server/actions/marketplace-seller", () => ({
  requestSelfDeliveryAction: (...a: unknown[]) => ask(...a),
  saveDeliveryModeAction: (...a: unknown[]) => mode(...a),
  saveZonePricesAction: (...a: unknown[]) => savePrices(...a),
  saveSellerDeliveryTermsAction: (...a: unknown[]) => saveTerms(...a),
  setSellerPickupAction: vi.fn(),
  listFreeShippingProductsAction: vi.fn(),
  setProductFreeShippingAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { DeliveryEditor } from "./delivery-editor";
import type { DeliveryPlan, PlanPrice } from "./delivery-plan-model";

const ORG = "11111111-1111-4111-8111-111111111111";
const RATES = [
  { governorate_key: "cairo", area_key: null, fee_egp: "80.00", duration_min_days: 1, duration_max_days: 2 },
  { governorate_key: "alexandria", area_key: null, fee_egp: null, duration_min_days: null, duration_max_days: null, free_shipping_min_egp: "9000" },
];

type Cells = Record<string, Partial<PlanPrice>>;
function plan(patch: Partial<DeliveryPlan> = {}, cells: Cells = {}): DeliveryPlan {
  return {
    on: true, mode: "aladdin", effective: "aladdin", self_delivery: "approved", allowed: false, request: "none", review_note: null,
    fast: false, seller_offers: true, allow_percent: 20, approve_percent: 50,
    zones: ZONES.map((zone) => ({
      zone, reached: zone !== "z3", served: true, days: START.zones[zone].days,
      prices: SIZES.flatMap((size) => (["normal", "fast"] as const).map((speed, i) => ({
        size, speed, reference_egp: START.zones[zone][size][i]!, live_egp: null, pending_egp: null, change_requested: false, request_note: null,
        ...cells[`${zone}.${size}.${speed}`],
      }))),
    })),
    ...patch,
  };
}
const SELF = { mode: "self", effective: "self", allowed: true, request: "approved" } as const;
const view = (p?: DeliveryPlan, locale: "ar" | "en" = "en") =>
  renderWithI18n(<DeliveryEditor organizationId={ORG} initialRates={RATES} initialPickup={false} plan={p} />, locale);
const cell = (zone: string, size: string, section = "Your prices, in EGP") =>
  within(within(screen.getByRole("region", { name: section })).getByRole("group", { name: zone })).getByLabelText(size);
const hint = (field: HTMLElement) => document.getElementById(field.getAttribute("aria-describedby")!.split(" ")[0]!)!.textContent;

beforeEach(() => vi.clearAllMocks());

describe("delivery page while the switch is off", () => {
  it("stays as it is today", () => {
    view(plan({ on: false }));
    expect(screen.queryByText("Who delivers your orders?")).toBeNull();
    expect(screen.getByLabelText(/Cairo \(All areas\) — Delivery fee/)).toHaveValue("80");
  });
});

describe("with Aladdin's courier", () => {
  it("shows preparation days, the starting price and pickup, and none of the old price fields", () => {
    view(plan());
    expect(screen.getByRole("button", { name: /Aladdin's courier/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText(/^Preparation days/)).toBeInTheDocument();
    expect(screen.getByText(/Starts from .*60.* in Cairo and Giza/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Buyers can choose to pick up" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Delivery fee/)).toBeNull();
    expect(screen.queryByText("Your prices, in EGP")).toBeNull();
  });

  it("says that the showroom pays for its own offer, and shows a place that has its own minimum", () => {
    view(plan());
    expect(screen.getByText(/you receive .*200.* less/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Alexandria .*Free shipping from/)).toHaveValue("9000");
    expect(screen.queryByLabelText(/Cairo .*Free shipping from/)).toBeNull();
  });

  it("hides the showroom's offer when Aladdin does not allow it, without losing it on save", async () => {
    saveTerms.mockResolvedValue({ ok: true, missing: [] });
    view(plan({ seller_offers: false }));
    expect(screen.queryByLabelText(/Free for orders from/)).toBeNull();
    expect(screen.queryByText("Products that always ship free")).toBeNull();
    expect(screen.getByText(/offers by showrooms are stopped/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save delivery settings" }));
    await waitFor(() => expect(saveTerms).toHaveBeenCalled());
    expect(saveTerms.mock.calls[0]![2][0]).toMatchObject({ fee_egp: 80, duration_min_days: 1 });
    expect(saveTerms.mock.calls[0]![2][1]).toMatchObject({ free_shipping_min_egp: 9000 });
  });

  it("asks for approval, then waits", async () => {
    ask.mockResolvedValue({ ok: true, plan: plan({ request: "asked" }) });
    view(plan());
    expect(screen.getByRole("button", { name: /I deliver myself/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Ask for approval" }));
    expect(await screen.findByText(/Waiting for Aladdin's approval/)).toBeInTheDocument();
    expect(ask).toHaveBeenCalledWith(ORG);
    expect(screen.queryByRole("button", { name: /Ask for approval/ })).toBeNull();
  });

  it("shows a refusal with its note, and lets the showroom ask again", () => {
    view(plan({ request: "refused", review_note: "Late orders" }));
    expect(screen.getByText("Aladdin did not approve your request.")).toBeInTheDocument();
    expect(screen.getByText("Aladdin's note: Late orders")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ask for approval again" })).toBeInTheDocument();
  });

  it("offers no request while self-delivery is closed for everyone", () => {
    view(plan({ self_delivery: "none" }));
    expect(screen.getByText("Not available now.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ask for approval/ })).toBeNull();
  });

  it("tells a showroom that lost the permission that its prices are kept", () => {
    view(plan({ mode: "self", effective: "aladdin", request: "refused" }));
    expect(screen.getByText(/Your own delivery is stopped now/)).toBeInTheDocument();
  });

  it("switches to self-delivery once it is allowed", async () => {
    mode.mockResolvedValue({ ok: true, plan: plan(SELF) });
    view(plan({ allowed: true, request: "approved" }));
    fireEvent.click(screen.getByRole("button", { name: /I deliver myself/ }));
    expect(await screen.findByText("Your prices, in EGP")).toBeInTheDocument();
    expect(mode).toHaveBeenCalledWith(ORG, "self");
    expect(screen.getByText("Customers cannot choose delivery until you enter your prices.")).toBeInTheDocument();
  });

  it("shows the database's refusal in words", async () => {
    mode.mockResolvedValue({ ok: false, code: "self_delivery_not_allowed" });
    view(plan({ allowed: true }));
    fireEvent.click(screen.getByRole("button", { name: /I deliver myself/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Delivering yourself needs Aladdin's approval");
  });
});

describe("a showroom that delivers itself", () => {
  const CELLS: Cells = {
    "z1.light.normal": { live_egp: 60 },
    "z1.heavy.normal": { live_egp: 762 },
    "z2.medium.normal": { live_egp: 450, pending_egp: 800 },
    "z2.heavy.normal": { live_egp: 1700, change_requested: true, request_note: "1,300 is fair" },
  };

  it("lists only the zones its places reach, each price beside the usual one", () => {
    view(plan(SELF, CELLS));
    expect(screen.queryByText("Upper Egypt and far governorates")).toBeNull();
    expect(hint(cell("Cairo and Giza", "Medium"))).toMatch(/^Usual .*200/);
    expect(cell("Cairo and Giza", "Heavy")).toHaveValue("762");
    expect(hint(cell("Cairo and Giza", "Heavy"))).toBe("27% above usual");
    expect(cell("Delta, Canal and Alexandria", "Medium")).toHaveValue("800");
    expect(hint(cell("Delta, Canal and Alexandria", "Medium"))).toMatch(/^Waiting for approval, .*450.* works now/);
    expect(hint(cell("Delta, Canal and Alexandria", "Heavy"))).toBe("Aladdin asks you to lower it: 1,300 is fair");
  });

  it("hides the price of each place, keeps its days, and counts the places without days", () => {
    view(plan(SELF, CELLS));
    expect(screen.queryByLabelText(/Delivery fee/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /next-day/ })).toBeNull();
    expect(screen.getByLabelText(/Cairo \(All areas\) — Delivery takes from/)).toHaveValue("1");
    expect(screen.getByText(/1 places have no delivery days/)).toBeInTheDocument();
    expect(screen.getByText("You bear the cost of the delivery.")).toBeInTheDocument();
  });

  it("sends only what changed, Arabic digits included, and an emptied price as null", async () => {
    savePrices.mockResolvedValue({ ok: true, plan: plan(SELF, { ...CELLS, "z1.medium.normal": { live_egp: null, pending_egp: 400 }, "z1.light.normal": {} }) });
    view(plan(SELF, CELLS));
    const save = screen.getByRole("button", { name: "Save prices" });
    expect(save).toBeDisabled();
    fireEvent.change(cell("Cairo and Giza", "Medium"), { target: { value: "٤٠٠" } });
    expect(hint(cell("Cairo and Giza", "Medium"))).toBe("Will wait for Aladdin's approval");
    fireEvent.change(cell("Cairo and Giza", "Light"), { target: { value: "" } });
    fireEvent.click(save);
    expect(await screen.findByText("Saved. Some prices wait for Aladdin's approval.")).toBeInTheDocument();
    expect(savePrices).toHaveBeenCalledWith(ORG, [
      { zone: "z1", size: "light", speed: "normal", price_egp: null },
      { zone: "z1", size: "medium", speed: "normal", price_egp: 400 },
    ]);
    expect(cell("Cairo and Giza", "Medium")).toHaveValue("400");
    expect(hint(cell("Cairo and Giza", "Medium"))).toBe("Waiting for approval");
  });

  it("does not warn that a lower price will wait", () => {
    view(plan(SELF, { "z1.light.normal": { live_egp: 200 } }));
    fireEvent.change(cell("Cairo and Giza", "Light"), { target: { value: "150" } });
    expect(hint(cell("Cairo and Giza", "Light"))).toBe("150% above usual");
  });

  it("asks before a price falls to less than half, and saves only after yes", async () => {
    savePrices.mockResolvedValue({ ok: true, plan: plan(SELF, { "z1.light.normal": { live_egp: 20 } }) });
    view(plan(SELF, { "z1.light.normal": { live_egp: 200 } }));
    fireEvent.change(cell("Cairo and Giza", "Light"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    const question = screen.getByRole("group", { name: "Are these prices right?" });
    expect(question.textContent!.replace(/\u00a0/g, " ")).toMatch(/Cairo and Giza, Light: from .*200.* to .*20/);
    expect(savePrices).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole("button", { name: "Go back" }));
    expect(screen.queryByRole("group", { name: "Are these prices right?" })).toBeNull();
    expect(cell("Cairo and Giza", "Light")).toHaveValue("20");
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, save" }));
    expect(await screen.findByText("Prices saved.")).toBeInTheDocument();
    expect(savePrices).toHaveBeenCalledTimes(1);
  });

  it("closes the question when a price is edited again", () => {
    view(plan(SELF, { "z1.light.normal": { live_egp: 200 } }));
    fireEvent.change(cell("Cairo and Giza", "Light"), { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    fireEvent.change(cell("Cairo and Giza", "Light"), { target: { value: "180" } });
    expect(screen.queryByRole("button", { name: "Yes, save" })).toBeNull();
  });

  it("does not ask about exactly half, a removed price or a first price", async () => {
    savePrices.mockResolvedValue({ ok: true, plan: plan(SELF) });
    view(plan(SELF, { "z1.light.normal": { live_egp: 200 }, "z1.heavy.normal": { live_egp: 600 } }));
    fireEvent.change(cell("Cairo and Giza", "Light"), { target: { value: "100" } });
    fireEvent.change(cell("Cairo and Giza", "Heavy"), { target: { value: "" } });
    fireEvent.change(cell("Cairo and Giza", "Medium"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    await waitFor(() => expect(savePrices).toHaveBeenCalledTimes(1));
  });

  it("refuses a value that is not a price, on its own field", () => {
    view(plan(SELF, CELLS));
    fireEvent.change(cell("Cairo and Giza", "Medium"), { target: { value: "20001" } });
    expect(cell("Cairo and Giza", "Medium")).toBeInvalid();
    expect(screen.getByRole("button", { name: "Save prices" })).toBeDisabled();
  });

  it("asks for fast prices only when showrooms may offer it, never below the normal price", () => {
    const { unmount } = view(plan(SELF, CELLS));
    expect(screen.queryByText("Your fast delivery prices, in EGP")).toBeNull();
    unmount();
    view(plan({ ...SELF, fast: true }, CELLS));
    const fast = cell("Cairo and Giza", "Light", "Your fast delivery prices, in EGP");
    fireEvent.change(fast, { target: { value: "50" } });
    expect(fast).toBeInvalid();
    expect(screen.getByText("The fast price must not be below the normal one.")).toBeInTheDocument();
    fireEvent.change(fast, { target: { value: "110" } });
    expect(screen.getByRole("button", { name: "Save prices" })).toBeEnabled();
  });

  it("keeps what was typed when the save is refused", async () => {
    savePrices.mockResolvedValue({ ok: false, code: "zone_not_covered", detail: "z1.medium.normal" });
    view(plan(SELF, CELLS));
    fireEvent.change(cell("Cairo and Giza", "Medium"), { target: { value: "210" } });
    fireEvent.click(screen.getByRole("button", { name: "Save prices" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/not among your delivery places/);
    expect(screen.queryByText(/z1\.medium/)).toBeNull();
    expect(cell("Cairo and Giza", "Medium")).toHaveValue("210");
  });
});
