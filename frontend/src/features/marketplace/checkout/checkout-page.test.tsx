import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import { CheckoutPage } from "./checkout-page";
import type { CheckoutPrepared } from "./checkout-model";

const prepare = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/server/actions/marketplace-checkout", () => ({
  prepareCheckoutAction: (...a: unknown[]) => prepare(...a),
  confirmCheckoutAction: vi.fn(),
  confirmReceiptAction: vi.fn(),
  removeReceiptAction: vi.fn(),
  requestReceiptUploadAction: vi.fn(),
}));
vi.mock("@/server/actions/profile-identity", () => ({ setPhoneAction: vi.fn() }));
const startBusiness = vi.fn();
vi.mock("@/server/actions/phone-verification", () => ({
  startPrimaryPhoneVerification: vi.fn(), verifyPrimaryPhone: vi.fn(), startExtraPhoneVerification: vi.fn(), verifyExtraPhone: vi.fn(),
  startBusinessPhoneVerification: (...a: unknown[]) => startBusiness(...a), verifyBusinessPhone: vi.fn(),
}));
const cart = { ready: true, lines: [{ slug: "chair", sku: "C-1", qty: 1 }], clear: vi.fn() };
vi.mock("@/features/marketplace/live/live-cart-store", () => ({ useLiveCart: () => cart }));

/** A quote as `marketplace_checkout_prepare` returns it; without a deliverable address the fee is 0 and not free. */
function prepared(delivery: { status: string; free: boolean; fee: number }, missing: string[], instapay = false): CheckoutPrepared {
  const total = 450 + delivery.fee;
  return {
    session_id: "8e2fa447-ab36-450b-9055-5aa6b04d915f",
    quote_hash: "h",
    expires_at: "2026-11-30T00:00:00Z",
    ready: missing.length === 0,
    missing,
    quote: {
      lines: [{ slug: "chair", sku: "C-1", status: "ok", name_ar: "كرسي", name_en: "Chair", quantity: 1, line_total_egp: 450 }],
      seller: { name: "Showroom", pickup_available: true },
      fulfilment: "delivery",
      delivery_speed: "standard",
      subtotal_egp: 450,
      delivery_fee_egp: delivery.fee,
      total_egp: total,
      delivery: { status: delivery.status, free: delivery.free, fee_egp: delivery.fee },
      payment: {
        method: instapay ? "instapay_full" : "cod",
        pay_now_egp: instapay ? total : 0,
        balance_due_egp: instapay ? 0 : total,
        instapay: instapay ? { address: "shop@instapay", account_name: "Shop" } : null,
        methods_enabled: { cod: !instapay, instapay_full: instapay, instapay_deposit: false },
      },
      receipt_required: instapay,
      non_returnable_lines: [],
      warnings: [],
    },
  };
}

/** The value beside a label in the order summary. */
const summary = (label: string) => screen.getByText(label, { selector: "dt, dt strong" }).closest("div")!.querySelector("dd")!;

const show = async (p: CheckoutPrepared, locale: "en" | "ar" = "en") => {
  prepare.mockResolvedValue({ ok: true, prepared: p });
  renderWithI18n(<CheckoutPage addresses={[]} userName="" accountPhone={null} base="/home" business={null} />, locale);
  await screen.findByRole("heading", { name: locale === "ar" ? "ملخص الطلب" : "Order summary" });
};

beforeEach(() => { prepare.mockReset(); startBusiness.mockReset(); });

describe("checkout delivery fee", () => {
  it("is not shown as free, and the total not as final, before an address is chosen", async () => {
    await show(prepared({ status: "not_available", free: false, fee: 0 }, ["address_missing"]));
    expect(summary("Delivery")).toHaveTextContent("Known after you choose an address");
    expect(summary("Total")).toHaveTextContent("—");
    expect(screen.queryByText("Free")).toBeNull();
    expect(screen.getByRole("link", { name: "Add an address" })).toHaveAttribute("href", "/home/addresses?from=checkout");
  });

  it("says so in Arabic", async () => {
    await show(prepared({ status: "not_available", free: false, fee: 0 }, ["address_missing"]), "ar");
    expect(summary("التوصيل")).toHaveTextContent("يتحدد بعد اختيار العنوان");
    expect(screen.queryByText("مجاني")).toBeNull();
  });

  it("shows no figure for an address the showroom does not deliver to", async () => {
    await show(prepared({ status: "not_available", free: false, fee: 0 }, ["delivery_not_available"]));
    expect(summary("Delivery")).toHaveTextContent("—");
    expect(summary("Total")).toHaveTextContent("—");
  });

  it("asks for no transfer while the amount is unknown", async () => {
    await show(prepared({ status: "not_available", free: false, fee: 0 }, ["address_missing", "receipt_required"], true));
    // The page starts on cash and switches to the offered InstaPay method one render after the summary appears.
    expect(await screen.findByText("The transfer details appear once the delivery fee is known.")).toBeInTheDocument();
    expect(screen.queryByText(/shop@instapay/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Upload receipt" })).toBeNull();
    expect(summary("Paid now")).toHaveTextContent("—");
    expect(summary("Due on receipt")).toHaveTextContent("—");
  });

  it("keeps a real free delivery and a real fee in the total", async () => {
    await show(prepared({ status: "available", free: true, fee: 0 }, []));
    expect(summary("Delivery")).toHaveTextContent("Free");
    expect(summary("Total")).toHaveTextContent("450");
  });

  it("adds a known fee to the total", async () => {
    await show(prepared({ status: "available", free: false, fee: 80 }, []));
    expect(summary("Delivery")).toHaveTextContent("80");
    expect(summary("Total")).toHaveTextContent("530");
  });
});

describe("checkout for a business account", () => {
  const business = { orgId: "11111111-1111-4111-8111-111111111111", contactPhone: "+201055555555" };
  const branch = {
    id: "22222222-2222-4222-8222-222222222222", kind: "work" as const, nickname: "Main", governorate_key: "cairo", area_key: "maadi", district: null,
    street: "Road 9", building: "4", floor: null, apartment: null, landmark: null, latitude: null, longitude: null, location_source: "manual" as const, created_at: "2026-12-21T00:00:00Z",
    recipient_first_name: "Omar", recipient_last_name: "Said", recipient_phone_e164: "+201099999999", recipient_phone_verified: false, is_default: false,
  };
  const showBusiness = async (p: CheckoutPrepared, addresses: typeof branch[] = []) => {
    prepare.mockResolvedValue({ ok: true, prepared: p });
    renderWithI18n(<CheckoutPage addresses={addresses} userName="" accountPhone={null} base="/showroom" business={business} />, "en");
    await screen.findByRole("heading", { name: "Order summary" });
  };

  it("sends a business to its own addresses page, never to /home", async () => {
    await showBusiness(prepared({ status: "not_available", free: false, fee: 0 }, ["address_missing"]));
    expect(screen.getByRole("link", { name: "Add an address" })).toHaveAttribute("href", "/showroom/addresses?from=checkout");
    expect(document.body.innerHTML).not.toContain("/home/");
  });

  it("offers the branch addresses it was given", async () => {
    await showBusiness(prepared({ status: "available", free: true, fee: 0 }, []), [branch]);
    expect(screen.getAllByText(/Main — Cairo/).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Add an address" })).toBeNull();
  });

  it("says a recipient is missing and links to the branch address", async () => {
    await showBusiness(prepared({ status: "available", free: true, fee: 0 }, ["recipient_missing"]), [branch]);
    expect(screen.getByText("Add who receives the order to this branch address.")).toBeInTheDocument();
  });

  it("confirms the recipient number for the business from the page", async () => {
    startBusiness.mockResolvedValue({ status: "unavailable" });
    await showBusiness(prepared({ status: "available", free: true, fee: 0 }, ["phone_unverified"]), [branch]);
    fireEvent.click(screen.getByRole("button", { name: "Send me a code" }));
    await waitFor(() => expect(startBusiness).toHaveBeenCalledWith(business.orgId, "+201099999999"));
  });
});
