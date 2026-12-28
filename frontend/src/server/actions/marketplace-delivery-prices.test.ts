import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELIVERY_PRICES_START as START } from "@/lib/marketplace/delivery-prices";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), revalidate: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => ({ rpc: mocks.rpc }) }));

import { ar } from "@/lib/i18n/messages/ar";
import { en } from "@/lib/i18n/messages/en";
import { requirementFor } from "@/lib/permissions/admin";
import { reviewSelfDeliveryAction, reviewZonePriceAction, saveDeliveryPricesAction } from "./marketplace-delivery-prices";

const ORG = "71000001-0000-4000-8000-000000000001";
const PRICE = { organizationId: ORG, zone: "z1", size: "light", speed: "normal", revision: 3 } as const;
const code = (name: string) => ({ ok: false, code: `marketplaceDelivery.errors.${name}` });

beforeEach(() => {
  mocks.rpc.mockReset().mockResolvedValue({ data: null, error: null });
  mocks.revalidate.mockReset();
});

describe("saveDeliveryPricesAction", () => {
  it("saves a valid document over the version it was read from", async () => {
    expect(await saveDeliveryPricesAction(START, 1, "fuel went up")).toEqual({ ok: true, code: "marketplaceDelivery.saved" });
    expect(mocks.rpc).toHaveBeenCalledWith("admin_marketplace_delivery_prices_save", { p_settings: START, p_expected_version: 1, p_reason: "fuel went up" });
    expect(mocks.revalidate).toHaveBeenCalledWith("/admin/marketplace/delivery", "layout");
  });
  it("never sends an invalid document to the database", async () => {
    expect(await saveDeliveryPricesAction({ ...START, approve_percent: 1 }, 1, "why")).toEqual(code("invalid"));
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it.each([
    [{ code: "42501", message: "permission marketplace_delivery.manage is required" }, "forbidden"],
    [{ code: "22023", message: "stale settings" }, "stale"],
    [{ code: "22023", message: "a reason of 3-500 characters is required" }, "reason"],
    [{ code: "22023", message: "no changes" }, "unchanged"],
    [{ code: "22023", message: "invalid delivery prices: types.paint" }, "invalid"],
    [{ code: "57P01", message: "down" }, "unavailable"],
  ])("maps %o to %s and refreshes nothing", async (error, name) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    expect(await saveDeliveryPricesAction(START, 1, "why")).toEqual(code(name));
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });
});

describe("reviewSelfDeliveryAction", () => {
  it("approves without a note and refuses with one", async () => {
    expect(await reviewSelfDeliveryAction(ORG, true, "")).toEqual({ ok: true, code: "marketplaceDelivery.showrooms.done.approved" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_marketplace_self_delivery_review", { p_organization_id: ORG, p_approve: true, p_note: undefined });
    expect(await reviewSelfDeliveryAction(ORG, false, " Orders arrived late ")).toEqual({ ok: true, code: "marketplaceDelivery.showrooms.done.refused" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_marketplace_self_delivery_review", { p_organization_id: ORG, p_approve: false, p_note: "Orders arrived late" });
  });
  it.each([
    [{ code: "23514", message: "mp:stale_review" }, "staleReview"],
    [{ code: "42501", message: "you cannot review your own organization" }, "own"],
    [{ code: "42501", message: "permission marketplace_delivery.review is required" }, "forbidden"],
    [{ code: "22023", message: "a reason of 3-500 characters is required" }, "note"],
  ])("maps %o to %s", async (error, name) => {
    mocks.rpc.mockResolvedValue({ data: null, error });
    expect(await reviewSelfDeliveryAction(ORG, false, "why")).toEqual(code(name));
  });
  it("refuses a malformed id without a call", async () => {
    expect(await reviewSelfDeliveryAction("x", true, "")).toEqual(code("unavailable"));
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("reviewZonePriceAction", () => {
  it("decides on the revision the admin saw", async () => {
    expect(await reviewZonePriceAction(PRICE, "approve", "")).toEqual({ ok: true, code: "marketplaceDelivery.showrooms.done.price" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("admin_marketplace_zone_price_review", {
      p_organization_id: ORG, p_zone: "z1", p_size: "light", p_speed: "normal", p_revision: 3, p_action: "approve", p_note: undefined,
    });
    expect(await reviewZonePriceAction(PRICE, "ask_change", "closer to 60")).toEqual({ ok: true, code: "marketplaceDelivery.showrooms.done.asked" });
    expect(mocks.revalidate).toHaveBeenLastCalledWith("/admin/marketplace/delivery/showrooms");
  });
});

it("opens both pages with marketplace_delivery.view", () => {
  expect(requirementFor("/admin/marketplace/delivery")).toBe("marketplace_delivery.view");
  expect(requirementFor("/admin/marketplace/delivery/showrooms")).toBe("marketplace_delivery.view");
});

it("has a sentence in both languages for every answer it can return", () => {
  const codes = [
    "saved",
    ...["forbidden", "stale", "staleReview", "reason", "note", "unchanged", "invalid", "own", "unavailable"].map((name) => `errors.${name}`),
    ...["approved", "refused", "price", "asked"].map((name) => `showrooms.done.${name}`),
  ];
  for (const messages of [ar, en]) {
    for (const code of codes) {
      const text = code.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], messages.marketplaceDelivery);
      expect(text, code).toEqual(expect.stringMatching(/\S/));
    }
  }
});
