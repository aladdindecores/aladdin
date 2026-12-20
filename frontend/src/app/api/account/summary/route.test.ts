import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ account: null as null | Record<string, unknown>, locale: "en" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: state.locale }) }) }));
vi.mock("@/lib/env", () => ({ isMarketplacePreviewEnabled: () => true }));
vi.mock("@/lib/workspace/account-base", () => ({ accountBase: async () => "/showroom" }));
vi.mock("@/server/queries/profile-identity", () => ({ loadMyIdentity: async () => ({ displayName: "Ahmed Amin", avatarUrl: "/me" }) }));
vi.mock("@/server/queries/business-account", () => ({ loadBusinessAccount: async () => state.account }));

import { GET } from "./route";

beforeEach(() => {
  state.account = null;
  state.locale = "en";
});

describe("/api/account/summary", () => {
  it("is the person for a personal account", async () => {
    expect(await (await GET()).json()).toEqual({ name: "Ahmed Amin", avatarUrl: "/me", addresses: true, base: "/showroom", business: false });
  });

  it("is the business, in the reader's language, for a business account", async () => {
    state.account = { name: "Nile", nameAr: "النيل", nameEn: "Nile", logoUrl: "/logo" };
    expect(await (await GET()).json()).toMatchObject({ name: "Nile", avatarUrl: "/logo", business: true });
    state.locale = "ar";
    expect(await (await GET()).json()).toMatchObject({ name: "النيل" });
  });
});
