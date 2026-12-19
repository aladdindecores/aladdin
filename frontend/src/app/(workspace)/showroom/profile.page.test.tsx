import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const state = vi.hoisted(() => ({ base: "/showroom" }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => state.base }));
vi.mock("@/features/showroom-shell/context", () => ({ requireShowroomContext: async () => ({}) }));
vi.mock("@/features/showroom-shell/settings/settings", () => ({ ShowroomSettings: ({ section }: { section?: string }) => <p data-testid="section">{section}</p> }));

import Page from "./profile/page";

describe("/showroom/profile", () => {
  it("is the business section of the showroom settings", async () => {
    state.base = "/showroom";
    expect(render(await Page()).getByTestId("section").textContent).toBe("business");
  });
  it("sends another account type to its own module", async () => {
    state.base = "/supplier";
    await expect(Page()).rejects.toThrow("REDIRECT /supplier/profile");
  });
});
