import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/provider";
import { PAYMENT_SETTINGS_START, type PaymentSettings } from "@/lib/marketplace/payment-settings";

const save = vi.fn();
const refresh = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-payment-settings", () => ({ savePaymentSettingsAction: (...a: unknown[]) => save(...a) }));
vi.mock("@/components/ui/toast", () => ({ showToast: (...a: unknown[]) => toast(...a) }));

import { PaymentSettingsForm } from "./payment-settings";
import { PaymentSettingsHistory } from "./payment-settings-history";

beforeEach(() => {
  vi.clearAllMocks();
  save.mockResolvedValue({ ok: true, code: "marketplacePayments.saved" });
});

const view = (patch: Partial<PaymentSettings> = {}, canManage = true, locale: "ar" | "en" = "en") =>
  render(
    <I18nProvider locale={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
      <PaymentSettingsForm settings={{ ...PAYMENT_SETTINGS_START, ...patch }} version={4} canManage={canManage} today="2026-12-27" />
    </I18nProvider>,
  );
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const saveButton = () => screen.getByRole("button", { name: "Save settings" }) as HTMLButtonElement;
const choose = (group: string, name: RegExp) => fireEvent.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name }));
const REASON = "Reason for the change";

describe("PaymentSettingsForm", () => {
  it("saves Aladdin's InstaPay account trimmed, and only with both the address and the name", async () => {
    view();
    type(REASON, "the account was opened");
    type("InstaPay address", " aladdin@instapay ");
    expect(screen.getByText("Write the account holder as InstaPay shows it.")).toBeInTheDocument();
    expect(saveButton().disabled).toBe(true);
    type("Account holder", "Aladdin");
    fireEvent.click(saveButton());
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...PAYMENT_SETTINGS_START, instapay_address: "aladdin@instapay", instapay_account_name: "Aladdin" }, 4, "the account was opened"));
  });

  it("saves only a real change with a reason", () => {
    view();
    expect(saveButton().disabled).toBe(true);
    type(REASON, "the accountant asked");
    expect(saveButton().disabled).toBe(true);
    type("Aladdin's share", "6");
    expect(saveButton().disabled).toBe(false);
    type(REASON, " a ");
    expect(saveButton().disabled).toBe(true);
    type(REASON, "the accountant asked");
    type("Aladdin's share", "5");
    expect(saveButton().disabled).toBe(true);
  });

  it("reads Arabic digits and saves over the version it was given", async () => {
    view({}, true, "ar");
    type("نسبة علاء الدين", "٧٫٥");
    type("سبب التغيير", "تعديل من المحاسب");
    fireEvent.click(screen.getByRole("button", { name: "حفظ الإعدادات" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...PAYMENT_SETTINGS_START, commission_percent: 7.5 }, 4, "تعديل من المحاسب"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith("تم حفظ الإعدادات.");
  });

  it.each(["51", "", "-1", "1.234"])("refuses a commission of '%s' on the field itself", (value) => {
    view();
    type(REASON, "the accountant asked");
    type("Aladdin's share", value);
    const field = screen.getByLabelText("Aladdin's share");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    const ids = field.getAttribute("aria-describedby")!.split(" ");
    expect(ids.map((id) => document.getElementById(id)?.textContent).join(" ")).toMatch(/from 0 to 50/);
    expect(saveButton().disabled).toBe(true);
  });

  it("keeps the deposit percentage when the deposit is switched off", async () => {
    view();
    type("Deposit percentage", "999");
    choose("Paying with a deposit", /^Off/);
    expect(screen.queryByLabelText("Deposit percentage")).toBeNull();
    type(REASON, "no deposits now");
    fireEvent.click(saveButton());
    await waitFor(() => expect(save).toHaveBeenCalledWith({ ...PAYMENT_SETTINGS_START, deposit_enabled: false, deposit_percent: 30 }, 4, "no deposits now"));
  });

  it("asks who pays the rest of the shipping only when there is a rest", () => {
    view();
    expect(screen.queryByLabelText("Who pays the rest of the shipping?")).toBeNull();
    choose("What do we deduct from the buyer?", /^Nothing/);
    expect(screen.getByLabelText("Who pays the rest of the shipping?")).toBeTruthy();
  });

  it("states the full refund rule as text", () => {
    view();
    expect(screen.getByText(/always gets a full refund. This is fixed/)).toBeTruthy();
  });

  it("warns about a hold shorter than the return period and still saves", () => {
    view();
    expect(screen.queryByText(/shorter than 14 days/)).toBeNull();
    type("We hold the money after delivery", "7");
    expect(screen.getByText(/shorter than 14 days/)).toBeTruthy();
    type(REASON, "faster payouts");
    expect(saveButton().disabled).toBe(false);
  });

  it("follows the example live, and hides it while a number is wrong", () => {
    view();
    expect(screen.getByText(/paid on 14 Jan 2027|paid on Jan 14, 2027/)).toBeTruthy();
    choose("What do we deduct from the buyer?", /^Return shipping only/);
    expect(screen.getByText(/gets EGP\s9,800\.00 back/)).toBeTruthy();
    type("Aladdin's share", "51");
    expect(screen.getByText("Correct the numbers first to see the example.")).toBeTruthy();
  });

  it("keeps what was typed when someone else saved first", async () => {
    save.mockResolvedValue({ ok: false, code: "marketplacePayments.errors.stale" });
    view();
    type("Aladdin's share", "6");
    type(REASON, "the accountant asked");
    fireEvent.click(saveButton());
    expect(await screen.findByText(/Someone else saved newer settings/)).toBeTruthy();
    expect((screen.getByLabelText("Aladdin's share") as HTMLInputElement).value).toBe("6");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says so when the save itself fails", async () => {
    save.mockRejectedValue(new Error("network"));
    view();
    type("Aladdin's share", "6");
    type(REASON, "the accountant asked");
    fireEvent.click(saveButton());
    expect(await screen.findByText(/cannot be reached right now/)).toBeTruthy();
  });

  it("is read-only without the permission", () => {
    const { container } = view({}, false);
    expect(screen.queryByLabelText(REASON)).toBeNull();
    expect(screen.queryByRole("button", { name: "Save settings" })).toBeNull();
    const controls = [...container.querySelectorAll("button, input, select")] as HTMLButtonElement[];
    expect(controls.length).toBeGreaterThan(20);
    expect(controls.filter((c) => !c.disabled)).toEqual([]);
    // the chosen value is still named, not shown by colour alone
    expect(within(screen.getByRole("group", { name: "Who refunds the buyer?" })).getByRole("button", { name: /^Aladdin.*Selected/ })).toBeTruthy();
  });
});

describe("PaymentSettingsHistory", () => {
  const items = [
    { version: 2, at: "2026-12-27T10:00:00Z", actorName: "منى", reason: "تعديل من المحاسب", changes: [{ key: "commission_percent", from: 5, to: 7.5 }, { key: "deposit_enabled", from: true, to: false }, { key: "defect_bearer", from: "seller", to: "aladdin" }] },
    { version: 1, at: "2026-12-26T10:00:00Z", actorName: null, reason: "Start values", changes: [] },
  ];

  it("names each change, its reason and who made it", () => {
    render(<I18nProvider locale="ar" dir="rtl"><PaymentSettingsHistory items={items} locale="ar" /></I18nProvider>);
    // Intl puts an invisible direction mark (U+061C) after the Arabic percent sign
    expect(screen.getByText((text) => text.replace(/\u061c/g, "") === "العمولة: من ٥٪ إلى ٧٫٥٪")).toBeTruthy();
    expect(screen.getByText("العربون: من متاح إلى مغلق")).toBeTruthy();
    expect(screen.getByText("شحن المنتج المعيب: من المعرض إلى علاء الدين")).toBeTruthy();
    expect(screen.getByText("تعديل من المحاسب")).toBeTruthy();
    expect(screen.getByText(/بواسطة منى/)).toBeTruthy();
    expect(screen.getByText("القيم الأولى")).toBeTruthy();
    expect(screen.queryByText("Start values")).toBeNull();
  });
});
