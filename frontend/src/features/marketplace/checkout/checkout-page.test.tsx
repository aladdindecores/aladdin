import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import { CheckoutPage } from "./checkout-page";
import type { CheckoutPrepared } from "./checkout-model";

const prepare = vi.fn();
const confirm = vi.fn();
const startCard = vi.fn();
const push = vi.fn();
const replace = vi.fn();
const router = { refresh: vi.fn(), push, replace };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/server/actions/marketplace-card-payment", () => ({ startCardPaymentAction: (...a: unknown[]) => startCard(...a) }));
vi.mock("@/server/actions/marketplace-checkout", () => ({
  prepareCheckoutAction: (...a: unknown[]) => prepare(...a),
  confirmCheckoutAction: (...a: unknown[]) => confirm(...a),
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

beforeEach(() => { prepare.mockReset(); startBusiness.mockReset(); confirm.mockReset(); startCard.mockReset(); push.mockReset(); replace.mockReset(); });

describe("checkout by card", () => {
  const offered = () => {
    const p = prepared({ status: "available", free: false, fee: 50 }, []);
    p.quote!.payment.payee = "aladdin";
    p.quote!.payment.methods_enabled.card = true;
    return p;
  };
  const confirmed = { ok: true, confirmed: { checkout_id: "c", replayed: false, orders: [{ id: "o-1", order_number: "MO-1", status: "awaiting_payment", total_egp: 500, paid_now_egp: 500, payment_method: "card" }] } };
  const order = async (started: unknown) => {
    confirm.mockResolvedValue(confirmed);
    startCard.mockResolvedValue(started);
    await show(offered());
    fireEvent.click(screen.getByRole("radio", { name: /Card payment/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Confirm order/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Confirm order/ }));
  };

  it("stays a disabled promise while the database does not offer it", async () => {
    await show(prepared({ status: "available", free: false, fee: 50 }, []));
    expect(screen.getByRole("radio", { name: /Card payment/ })).toBeDisabled();
  });

  it("asks for no receipt", async () => {
    await show(offered());
    fireEvent.click(screen.getByRole("radio", { name: /Card payment/ }));
    expect(screen.queryByRole("button", { name: "Upload receipt" })).toBeNull();
    expect(screen.queryByText("Transfer receipt")).toBeNull();
  });

  it("opens Kashier's page for the order it just placed", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    await order({ ok: true, url: "https://pay.example/session" });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.example/session"));
    expect(startCard).toHaveBeenCalledWith("o-1");
    vi.unstubAllGlobals();
  });

  it("goes to the order when the payment page cannot be opened", async () => {
    await order({ ok: false, code: "card_unavailable" });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/market/orders/o-1"));
    expect(push).not.toHaveBeenCalled();
  });
});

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

describe("checkout while buyers pay Aladdin", () => {
  const central = (instapay: boolean, missing: string[] = []) => {
    const p = prepared({ status: "available", free: false, fee: 50 }, missing, instapay);
    p.quote!.payment.payee = "aladdin";
    return p;
  };

  it("names Aladdin as the one who is paid, not the showroom", async () => {
    await show(central(true, ["receipt_required"]), "ar");
    expect(await screen.findByText("تدفع لعلاء الدين، ونحوّل للمعرض بعد أن تستلم طلبك.")).toBeInTheDocument();
    expect(screen.getByText("تحوّل المبلغ إلى حساب علاء الدين وترفع صورة الإيصال.")).toBeInTheDocument();
    expect(await screen.findByText(/ويبدأ المعرض التجهيز بعد أن نتأكد من وصول التحويل/)).toBeInTheDocument();
  });

  it("says what a change of mind costs, only once the fee is known", async () => {
    const p = central(true);
    p.quote!.payment.change_mind = { delivery_egp: 50, return_shipping_egp: 60 };
    await show(p, "en");
    expect(screen.getByRole("note")).toHaveTextContent(/change your mind.*50.*delivery and.*60.*return shipping is taken off/);
  });

  it("promises everything back when nothing is taken off, and nothing before an address", async () => {
    const free = central(true);
    free.quote!.payment.change_mind = { delivery_egp: 0, return_shipping_egp: 0 };
    await show(free, "en");
    expect(screen.getByRole("note")).toHaveTextContent("If you change your mind after delivery, you get everything back.");
  });

  it("names no cost before the fee is known", async () => {
    const p = prepared({ status: "not_available", free: false, fee: 0 }, ["address_missing"], true);
    p.quote!.payment.payee = "aladdin";
    p.quote!.payment.change_mind = { delivery_egp: 0, return_shipping_egp: 0 };
    await show(p, "en");
    expect(screen.queryByText(/change your mind/)).toBeNull();
  });

  it("keeps today's wording while the switch is off", async () => {
    await show(prepared({ status: "available", free: false, fee: 50 }, [], true), "ar");
    expect(screen.queryByText(/تدفع لعلاء الدين/)).toBeNull();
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

describe("checkout delivery while customers pay Aladdin", () => {
  const central = (patch: Partial<CheckoutPrepared["quote"]["delivery"]>, fee = 200) => {
    const p = prepared({ status: "available", free: false, fee }, []);
    p.quote.delivery = { ...p.quote.delivery, delivered_by: "aladdin", free_offer: null, next_day: { arrival: "2026-12-30", fee_egp: 100 }, ...patch };
    return p;
  };

  it("calls the faster choice fast delivery with its date and extra, never next day", async () => {
    await show(central({}));
    const fast = screen.getByRole("radio", { name: /Fast delivery/ });
    expect(fast.closest("label")).toHaveTextContent(/30 Dec 2026.*EGP 100/);
    expect(screen.queryByText(/Next day/)).toBeNull();
    expect(summary("Delivery")).toHaveTextContent("EGP 200");
  });

  it("says it in Arabic", async () => {
    await show(central({}), "ar");
    expect(screen.getByRole("radio", { name: /توصيل سريع/ })).toBeInTheDocument();
    expect(screen.queryByText(/اليوم التالي/)).toBeNull();
  });

  it("keeps the old wording for an answer without the new key", async () => {
    await show(central({ delivered_by: undefined }));
    expect(screen.getByRole("radio", { name: /Next day/ })).toBeInTheDocument();
  });

  it("names whose offer made delivery free", async () => {
    await show(central({ free: true, free_offer: "showroom" }, 0));
    expect(summary("Delivery")).toHaveTextContent("FreeOffer from the showroom");
  });

  it("with an offer and fast delivery shows the extra alone", async () => {
    await show(central({ free: false, free_offer: "aladdin" }, 100));
    fireEvent.click(screen.getByRole("radio", { name: /Fast delivery/ }));
    await waitFor(() => expect(prepare).toHaveBeenLastCalledWith(expect.objectContaining({ speed: "next_day" })));
    await waitFor(() => expect(summary("Delivery")).toHaveTextContent("EGP 100Offer from Aladdin: you pay the fast extra only"));
  });

  it("goes back to normal delivery when the new address has no fast one", async () => {
    await show(central({}));
    prepare.mockResolvedValue({ ok: true, prepared: central({ next_day: null }) });
    fireEvent.click(screen.getByRole("radio", { name: /Fast delivery/ }));
    await waitFor(() => expect(prepare).toHaveBeenLastCalledWith(expect.objectContaining({ speed: "standard" })));
  });
});
