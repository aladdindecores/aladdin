import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ base: "/engineer", persona: "engineer" }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => state.base }));
vi.mock("@/server/queries/page-context", () => ({
  getPageContext: async () => ({ supabase: {}, locale: "en", org: { organizationId: "o1" } }),
}));
vi.mock("@/server/queries/personal-home", () => ({ loadPersonalHome: async () => ({ persona: state.persona }) }));
vi.mock("@/features/engineer/links", () => ({ isEngineer: (a: { persona: string }) => a.persona === "engineer" }));
vi.mock("@/features/showroom-shell/catalog/unified-catalog-data", () => ({
  loadUnifiedCatalogBatch: async () => ({ products: [], total: 0 }),
}));
vi.mock("@/features/showroom-shell/catalog/unified-catalog-results", () => ({ UnifiedCatalogResults: () => null }));
vi.mock("@/server/actions/b2b-unified-feed", () => ({ loadB2bSavedBatchAction: async () => null }));

import Page from "./page";

const show = async () => render(await Page({ searchParams: Promise.resolve({}) }));
const hrefs = (c: HTMLElement) => [...c.querySelectorAll("a")].map((a) => a.getAttribute("href"));

describe("business Saved page — the engineer's own lists", () => {
  beforeEach(() => {
    state.base = "/engineer";
    state.persona = "engineer";
  });

  it("links an engineer to their saved ideas and their own requests", async () => {
    const { container } = await show();
    expect(screen.getByTestId("my-engineer-lists")).toBeTruthy();
    expect(hrefs(container)).toEqual(expect.arrayContaining(["/home/engineer/saved", "/home/engineer/requests"]));
  });

  it.each([
    ["/engineer", "sales"],
    ["/supplier", "engineer"],
  ])("shows no such links on %s for a %s account", async (base, persona) => {
    state.base = base;
    state.persona = persona;
    await show();
    expect(screen.queryByTestId("my-engineer-lists")).toBeNull();
  });
});
