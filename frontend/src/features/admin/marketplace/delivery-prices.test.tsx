import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n/provider";
import { createTranslator } from "@/lib/i18n/translate";
import { DELIVERY_PRICES_START as START, type DeliveryPrices } from "@/lib/marketplace/delivery-prices";

const save = vi.fn();
const refresh = vi.fn();
const toast = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-delivery-prices", () => ({ saveDeliveryPricesAction: (...a: unknown[]) => save(...a) }));
vi.mock("@/components/ui/toast", () => ({ showToast: (...a: unknown[]) => toast(...a) }));

import { DeliveryPricesForm } from "./delivery-prices";
import { changeText } from "./delivery-text";

const TYPES = [{ key: "wall_panel", name: "Panels" }, { key: "wallpaper", name: "Wallpaper" }];
const REASON = "Reason for the change";

beforeEach(() => {
  vi.clearAllMocks();
  save.mockResolvedValue({ ok: true, code: "marketplaceDelivery.saved" });
});

const view = (patch: Partial<DeliveryPrices> = {}, canManage = true, locale: "ar" | "en" = "en") =>
  render(
    <I18nProvider locale={locale} dir={locale === "ar" ? "rtl" : "ltr"}>
      <DeliveryPricesForm prices={{ ...START, ...patch }} version={4} types={TYPES} canManage={canManage} today="2026-12-27" />
    </I18nProvider>,
  );
const open = (tab: string) => fireEvent.click(screen.getByRole("tab", { name: tab }));
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
/** The normal (0) or fast (1) row of a zone. */
const row = (zone: string, speed: 0 | 1 = 0) => within(screen.getAllByRole("group", { name: zone })[speed]!);
const saveButton = () => screen.getByRole("button", { name: "Save prices" }) as HTMLButtonElement;
const reason = (value = "transport went up") => type(screen.getByLabelText(REASON), value);
const saved = async () => {
  fireEvent.click(saveButton());
  await waitFor(() => expect(save).toHaveBeenCalled());
  return save.mock.calls[0]![0] as DeliveryPrices;
};

describe("DeliveryPricesForm", () => {
  it("saves only a real change with a reason, over the version it was given", async () => {
    view();
    reason();
    expect(saveButton().disabled).toBe(true);
    type(row("Cairo and Giza").getByLabelText("Medium"), "٢٥٠");
    expect(saveButton().disabled).toBe(false);
    reason(" a ");
    expect(saveButton().disabled).toBe(true);
    reason();
    expect((await saved()).zones.z1.medium).toEqual([250, 300]);
    expect(save).toHaveBeenCalledWith(expect.anything(), 4, "transport went up");
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(toast).toHaveBeenCalledWith("Prices saved.");
  });

  it("names a fast price below the normal one on that field, and points at the tab from another", () => {
    view();
    const field = row("Cairo and Giza", 1).getByLabelText("Light");
    type(field, "50");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(field.getAttribute("aria-describedby")!)?.textContent).toBe("The fast price cannot be below the normal one.");
    reason();
    expect(saveButton().disabled).toBe(true);
    open("Product sizes");
    expect(screen.getByText("Check the numbers in: Prices.")).toBeTruthy();
  });

  it("keeps the numbers of a zone that is switched off", async () => {
    view();
    fireEvent.click(row("Delta, Canal and Alexandria").getByRole("button", { name: "Stop delivering here" }));
    expect(screen.getAllByRole("group", { name: "Delta, Canal and Alexandria" })).toHaveLength(1);
    fireEvent.click(row("Delta, Canal and Alexandria").getByRole("button", { name: "Deliver here" }));
    expect((row("Delta, Canal and Alexandria").getByLabelText("Heavy") as HTMLInputElement).value).toBe("1200");
    fireEvent.click(row("Delta, Canal and Alexandria").getByRole("button", { name: "Stop delivering here" }));
    reason();
    expect((await saved()).zones.z2).toEqual({ ...START.zones.z2, on: false });
  });

  it("moves a governorate, and adds and removes a place", async () => {
    view();
    open("Zones");
    fireEvent.click(screen.getByRole("button", { name: "Suez" }));
    fireEvent.click(screen.getByRole("button", { name: "Cairo and Giza" }));
    expect(within(screen.getByRole("group", { name: "Cairo and Giza" })).getByRole("button", { name: "Suez" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove Obour, Qalyubia" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a place" }));
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).disabled).toBe(true);
    // "Try a price" below has the same two questions
    type(screen.getAllByLabelText("City or area")[0]!, "maadi");
    type(screen.getByLabelText("Rule"), "own");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    type(within(screen.getByRole("group", { name: "Maadi, Cairo" })).getAllByLabelText("Light")[0]!, "70");
    reason();
    const p = await saved();
    expect(p.governorates.suez).toBe("z1");
    expect(p.places).toEqual({ "cairo/maadi": { own: { days: [1, 2], light: [70, 110], medium: [200, 300], heavy: [600, 900] } } });
  });

  it("tries a price with the unsaved numbers and says why", () => {
    view();
    const result = () => screen.getByTestId("delivery-try").textContent;
    expect(result()).toMatch(/200\.00.*300\.00.*Cairo and Giza zone, size: Medium\./);
    type(row("Cairo and Giza").getByLabelText("Heavy"), "650");
    type(screen.getByLabelText("Quantity"), "40");
    expect(result()).toMatch(/650\.00.*size: Heavy\. The size went up because the quantity reached 40\./);
    type(row("Cairo and Giza").getByLabelText("Heavy"), "");
    expect(result()).toBe("Correct the numbers to see the price.");
  });

  it("asks for every part of Aladdin's offer before it can start", async () => {
    view();
    open("Free delivery");
    fireEvent.click(within(screen.getByRole("group", { name: "Is the offer on?" })).getByRole("button", { name: /^On/ }));
    expect(screen.getByText("Choose at least one zone.")).toBeTruthy();
    expect(screen.getByText("Choose the last day of the offer.")).toBeTruthy();
    type(screen.getByLabelText("Purchase needed (EGP)"), "3000");
    type(screen.getByLabelText("Most showrooms we pay for in one cart"), "0");
    expect(screen.getByText(/from 1 to 20/)).toBeTruthy();
    type(screen.getByLabelText("Most showrooms we pay for in one cart"), "2");
    fireEvent.click(screen.getByRole("button", { name: "Cairo and Giza" }));
    type(screen.getByLabelText("Last day of the offer"), "2026-12-01");
    expect(screen.getByText(/This offer has ended/)).toBeTruthy();
    type(screen.getByLabelText("Last day of the offer"), "2027-01-31");
    reason();
    expect((await saved()).platform_offer).toEqual({ on: true, min_egp: 3000, zones: ["z1"], last_day: "2027-01-31", max_showrooms: 2 });
  });

  it("keeps what was typed when someone else saved first, and offers the newer prices", async () => {
    save.mockResolvedValue({ ok: false, code: "marketplaceDelivery.errors.stale" });
    view();
    type(row("Cairo and Giza").getByLabelText("Medium"), "250");
    reason();
    await saved();
    expect(await screen.findByText(/Someone else saved newer prices/)).toBeTruthy();
    expect((row("Cairo and Giza").getByLabelText("Medium") as HTMLInputElement).value).toBe("250");
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Load the newer prices and drop my changes" }));
    expect(refresh).toHaveBeenCalled();
  });

  it("is read-only without the permission, except for trying a price", () => {
    view({ platform_offer: { on: true, min_egp: 3000, zones: ["z1"], last_day: "2027-01-31", max_showrooms: 3 } }, false);
    expect(screen.queryByRole("button", { name: "Save prices" })).toBeNull();
    for (const tab of ["Prices", "Zones", "Product sizes", "Free delivery"]) {
      open(tab);
      const tryBox = screen.queryByTestId("delivery-try")?.parentElement;
      const controls = [...screen.getByRole("tabpanel").querySelectorAll("button, input, select")].filter((c) => !tryBox?.contains(c)) as HTMLButtonElement[];
      expect(controls.length).toBeGreaterThan(3);
      expect(controls.filter((c) => !c.disabled)).toEqual([]);
    }
  });

  it("moves between the tabs with the arrow keys, in reading direction", () => {
    view({}, true, "ar");
    const first = screen.getByRole("tab", { name: "الأسعار" });
    first.style.direction = "rtl";
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "المناطق" }).getAttribute("aria-selected")).toBe("true");
  });
});

describe("changeText", () => {
  const text = (locale: "ar" | "en", key: string, from: unknown, to: unknown) => changeText({ key, from, to }, TYPES, createTranslator(locale), locale).replace(/[\u00a0\u061c\u200f]/g, " ");
  it.each([
    ["zones.z1.medium.1", 300, 400, "Cairo and Giza, Medium, fast: from EGP 300.00 to EGP 400.00"],
    ["zones.z1.on", true, false, "Delivery to Cairo and Giza: from On to Off"],
    ["zones.z1.days.0", 1, 2, "Cairo and Giza, arrival days, first: from 1 to 2"],
    ["governorates.suez", "z2", "z1", "Suez: from Delta, Canal and Alexandria to Cairo and Giza"],
    ["places.qalyubia/obour", { zone: "z1" }, null, "Obour, Qalyubia: from Price of Cairo and Giza to no special rule"],
    ["types.wallpaper.size", "light", "medium", "Size of Wallpaper: from Light to Medium"],
    ["types.new_type.raise_at", 0, 5, "Quantity that raises new_type: from 0 to 5"],
    ["fast_by", "aladdin", "all", "Who offers fast delivery: from Aladdin's courier only to Showrooms too"],
    ["allow_percent", 20, 25, "Allowed above our price: from 20% to 25%"],
    ["platform_offer.min_egp", null, 3000, "Minimum order in Aladdin's offer: from none to EGP 3,000.00"],
    ["platform_offer.max_showrooms", 3, 5, "Most showrooms in Aladdin's offer: from 3 to 5"],
    ["platform_offer.zones", [], ["z1", "z3"], "Zones in Aladdin's offer: from none to Cairo and Giza, Upper Egypt and far governorates"],
  ])("%s", (key, from, to, expected) => {
    expect(text("en", key, from, to)).toBe(expected);
  });
  it("shows every number of a place's own prices, so a change in any of them is visible", () => {
    const own = { days: [1, 3], light: [70, 120], medium: [250, 400], heavy: [700, 1000] };
    expect(text("ar", "places.cairo/maadi", null, { own })).toBe("المعادي، القاهرة: من بدون وضع خاص إلى سعر خاص (خفيف ٧٠ وسريع ١٢٠، متوسط ٢٥٠ وسريع ٤٠٠، ثقيل ٧٠٠ وسريع ١٬٠٠٠، من ١ إلى ٣ أيام)");
  });
});
