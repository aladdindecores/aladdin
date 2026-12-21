import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const state = vi.hoisted(() => ({ account: null as null | { orgId: string } }));
vi.mock("@/server/queries/business-account", () => ({ loadBusinessAccount: async () => state.account }));
vi.mock("@/lib/workspace/module-base", () => ({ moduleBase: async () => "/supplier" }));
vi.mock("@/features/profile/business-profile", () => ({ BusinessProfile: ({ settingsHref }: { settingsHref: string }) => <p data-testid="business">{settingsHref}</p> }));
vi.mock("@/features/profile/business-completion-card", () => ({ BusinessCompletionCard: () => <p data-testid="completion" /> }));
vi.mock("./settings/page", () => ({ default: () => <p data-testid="settings" /> }));

import Page from "./profile/page";

describe("/<type>/profile", () => {
  it("is the business profile for the business owner", async () => {
    state.account = { orgId: "org-1" };
    const view = render(await Page({ searchParams: Promise.resolve({}) }));
    expect(view.getByTestId("business").textContent).toBe("/supplier/settings");
    expect(view.getByTestId("completion")).toBeInTheDocument();
  });

  it("stays the settings page for anyone else", async () => {
    state.account = null;
    const view = render(await Page({ searchParams: Promise.resolve({}) }));
    expect(view.getByTestId("settings")).toBeInTheDocument();
    expect(view.queryByTestId("completion")).toBeNull();
  });
});
